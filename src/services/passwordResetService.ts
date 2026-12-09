import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { prisma } from "../prisma/index.js";
import { deliverPasswordResetMail } from "./auth/passwordResetMail.js";

const TOKEN_TTL_MS = 30 * 60 * 1000;
const MIN_PASSWORD = 8;

export const FORGOT_PASSWORD_MESSAGE =
  "Bu e-posta adresi sistemimizde kayıtlıysa şifre sıfırlama bağlantısı gönderilmiştir.";

export const RESET_LINK_INVALID_MESSAGE = "Bağlantı geçersiz veya süresi dolmuş.";

export const PASSWORD_TOO_SHORT_MESSAGE = "Şifre en az 8 karakter olmalı.";

export const PASSWORD_RESET_SUCCESS_MESSAGE =
  "Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.";

export const EMAIL_INVALID_MESSAGE = "Geçerli bir e-posta adresi girin.";

type ResetBody = { message: string; code?: string };

type LinkDelivery = (email: string, link: string) => Promise<void>;

async function defaultDeliver(email: string, link: string): Promise<void> {
  await deliverPasswordResetMail(email, link);
}

let deliverResetLink: LinkDelivery = defaultDeliver;

/** Testlerde mail taşıyıcısını değiştirmek için. Token ve şifre loglanmaz. */
export function setResetLinkDelivery(delivery: LinkDelivery): void {
  deliverResetLink = delivery;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function appBaseUrl(): string {
  const raw = process.env.FRONTEND_URL || process.env.PUBLIC_APP_URL || "http://localhost:5173";
  return raw.replace(/\/$/, "");
}

/**
 * Yeni hesap için şifre belirleme bağlantısı üretir (hoş geldin e-postası).
 * Kullanıcının açık eski bağlantıları geçersiz olur. Bağlantı tek kullanımlıktır.
 */
export async function createPasswordSetupLink(userId: string, ttlMs: number): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  await prisma.passwordResetToken.create({
    data: { userId, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlMs) },
  });
  return `${appBaseUrl()}/sifre-sifirla?token=${encodeURIComponent(raw)}&ilk=1`;
}

export function appLoginUrl(): string {
  return `${appBaseUrl()}/login`;
}

export async function requestPasswordReset(emailInput: unknown): Promise<{ status: number; body: ResetBody }> {
  if (typeof emailInput !== "string" || !isValidEmail(emailInput.trim())) {
    return { status: 400, body: { message: EMAIL_INVALID_MESSAGE } };
  }
  const email = emailInput.trim();
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, status: true, deletedAt: true },
  });
  if (user && !user.deletedAt && user.status === "ACTIVE") {
    const raw = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(raw), expiresAt },
    });
    const link = `${appBaseUrl()}/sifre-sifirla?token=${encodeURIComponent(raw)}`;
    try {
      await deliverResetLink(user.email, link);
    } catch {
      console.error("[auth-mail] kind=password-reset result=failed");
    }
  }
  return { status: 200, body: { message: FORGOT_PASSWORD_MESSAGE } };
}

export async function confirmPasswordReset(
  tokenInput: unknown,
  passwordInput: unknown
): Promise<{ status: number; body: ResetBody }> {
  if (typeof passwordInput !== "string" || passwordInput.length < MIN_PASSWORD) {
    return { status: 400, body: { message: PASSWORD_TOO_SHORT_MESSAGE, code: "PASSWORD_TOO_SHORT" } };
  }
  if (typeof tokenInput !== "string" || tokenInput.trim().length < 20) {
    return { status: 400, body: { message: RESET_LINK_INVALID_MESSAGE, code: "INVALID_TOKEN" } };
  }
  const tokenHash = hashToken(tokenInput.trim());
  const now = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!row || row.usedAt || row.expiresAt <= now) {
        throw new Error("invalid");
      }
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) throw new Error("invalid");
      const passwordHash = await bcrypt.hash(passwordInput, 10);
      await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
    });
  } catch {
    return { status: 400, body: { message: RESET_LINK_INVALID_MESSAGE, code: "INVALID_TOKEN" } };
  }
  return { status: 200, body: { message: PASSWORD_RESET_SUCCESS_MESSAGE } };
}
