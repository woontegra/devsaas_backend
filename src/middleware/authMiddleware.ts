import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../prisma/index.js";

export interface JwtPayload {
  userId: string;
  email: string;
  /** UserSession id — eski tokenlarda olmayabilir */
  sid?: string;
}

export interface AuthRequest extends Request {
  user?: JwtPayload;
}

/**
 * JWT secret resolution.
 * Production: JWT_SECRET zorunlu; yoksa process başlamamalı (server.ts kontrol eder).
 * Development: yoksa uyarı + geçici secret.
 */
export function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  const nodeEnv = process.env.NODE_ENV ?? "development";

  if (secret && secret.trim().length > 0 && secret !== "change-me-in-production") {
    return secret;
  }

  if (nodeEnv === "production") {
    throw new Error("JWT_SECRET must be set to a strong value in production.");
  }

  console.warn(
    "[SECURITY] JWT_SECRET is missing or insecure. Set a strong JWT_SECRET. Using a development-only fallback."
  );
  return "dev-only-insecure-secret-do-not-use-in-production";
}

let cachedSecret: string | null = null;

function getSecret(): string {
  if (!cachedSecret) cachedSecret = resolveJwtSecret();
  return cachedSecret;
}

/**
 * Hesap durumu kontrolü: silinen ya da pasife alınan kullanıcının elindeki eski giriş anahtarı
 * süresi dolana kadar çalışmasın diye her istekte bakılır (veri tabanı yükü için 60 sn ara bellek).
 */
const ACCOUNT_CACHE_MS = 60_000;
const accountCache = new Map<string, { state: "ACTIVE" | "INACTIVE" | "MISSING"; at: number }>();

async function accountState(userId: string): Promise<"ACTIVE" | "INACTIVE" | "MISSING"> {
  const hit = accountCache.get(userId);
  if (hit && Date.now() - hit.at < ACCOUNT_CACHE_MS) return hit.state;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true, deletedAt: true } });
  const state = !user || user.deletedAt ? "MISSING" : user.status === "ACTIVE" ? "ACTIVE" : "INACTIVE";
  accountCache.set(userId, { state, at: Date.now() });
  if (accountCache.size > 5000) accountCache.clear();
  return state;
}

/** Kullanıcı pasife alındığında / silindiğinde hemen etkili olsun diye ara belleği temizler. */
export function invalidateAccountState(userId: string): void {
  accountCache.delete(userId);
}

export async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid authorization header" });
    return;
  }
  const token = authHeader.slice(7);
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, getSecret()) as JwtPayload;
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }
  try {
    const state = await accountState(decoded.userId);
    if (state === "MISSING") {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }
    if (state === "INACTIVE") {
      res.status(403).json({ error: "Account is not active", code: "ACCOUNT_INACTIVE", message: "Hesabınız aktif değil." });
      return;
    }
  } catch {
    res.status(503).json({ error: "Hesap durumu doğrulanamadı. Lütfen tekrar deneyin." });
    return;
  }
  req.user = {
    userId: decoded.userId,
    email: decoded.email,
    sid: typeof decoded.sid === "string" ? decoded.sid : undefined,
  };
  next();
}

export function createToken(payload: JwtPayload): string {
  return jwt.sign(payload, getSecret(), { expiresIn: "7d" });
}
