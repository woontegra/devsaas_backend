import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { isValidEmail, normalizeEmail, normalizeTrPhone } from "../trial/phoneNormalize.js";
import { requestPasswordReset } from "../passwordResetService.js";
import {
  decideSaasWindow,
  type ExistingSubscription,
  type SaasPlan,
  type SaasProvisionResultCode,
} from "./saasProvisionDomain.js";

export type ProvisionRequest = {
  externalOrderId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  plan: SaasPlan;
  paidAt: Date;
  productCode?: string | null;
};

export type ProvisionUserRecord = {
  id: string;
  email: string;
  passwordHash: string;
  name: string | null;
  status: "ACTIVE" | "PASSIVE" | "SUSPENDED";
  deletedAt: Date | null;
  creditBalance: number;
  phoneNormalized: string | null;
  subscription: ExistingSubscription | null;
};

export type ProvisionLedgerRow = {
  externalOrderId: string;
  userId: string;
  subscriptionId: string;
  plan: SaasPlan;
  result: SaasProvisionResultCode;
  startsAt: Date;
  expiresAt: Date;
  paidAt: Date;
};

export type ApplyProvisionInput = {
  externalOrderId: string;
  email: string;
  customerName: string;
  phoneNormalized: string | null;
  passwordHash: string | null;
  paidAt: Date;
  plan: SaasPlan;
  decision: ReturnType<typeof decideSaasWindow>;
};

export interface SaasProvisionRepository {
  findByOrderId(externalOrderId: string): Promise<ProvisionLedgerRow | null>;
  findUserByEmail(email: string): Promise<ProvisionUserRecord | null>;
  isPhoneUsedByOther(phone: string, userId?: string): Promise<boolean>;
  apply(input: ApplyProvisionInput): Promise<{ row: ProvisionLedgerRow; replay: boolean }>;
}

export type ProvisionSuccess = {
  ok: true;
  idempotentReplay: boolean;
  provisionStatus: "COMPLETED";
  result: SaasProvisionResultCode;
  userId: string;
  subscriptionId: string;
  plan: SaasPlan;
  startsAt: string;
  expiresAt: string;
  mailSent: boolean;
};

export type ProvisionFailure = {
  ok: false;
  status: number;
  code: string;
  message: string;
};

export type ParsedProvision =
  | { ok: true; value: ProvisionRequest }
  | { ok: false; status: number; code: string; message: string };

const ORDER_ID_MAX = 120;

export function parseProvisionRequest(body: unknown): ParsedProvision {
  const row = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!row) {
    return { ok: false, status: 400, code: "INVALID_REQUEST", message: "Geçersiz istek." };
  }

  const externalOrderId = typeof row.externalOrderId === "string" ? row.externalOrderId.trim() : "";
  if (!externalOrderId || externalOrderId.length > ORDER_ID_MAX) {
    return { ok: false, status: 400, code: "INVALID_ORDER", message: "externalOrderId zorunludur." };
  }

  const customerName = typeof row.customerName === "string" ? row.customerName.trim() : "";
  if (!customerName) {
    return { ok: false, status: 400, code: "INVALID_NAME", message: "customerName zorunludur." };
  }

  const customerEmail = typeof row.customerEmail === "string" ? row.customerEmail : "";
  if (!isValidEmail(customerEmail)) {
    return { ok: false, status: 400, code: "INVALID_EMAIL", message: "Geçerli customerEmail zorunludur." };
  }

  const planRaw = typeof row.plan === "string" ? row.plan.trim().toLowerCase() : "";
  if (planRaw !== "monthly" && planRaw !== "yearly") {
    return { ok: false, status: 400, code: "INVALID_PLAN", message: "plan monthly veya yearly olmalıdır." };
  }

  const paidAtRaw = typeof row.paidAt === "string" ? row.paidAt.trim() : "";
  const paidAtMs = Date.parse(paidAtRaw);
  if (!paidAtRaw || Number.isNaN(paidAtMs)) {
    return { ok: false, status: 400, code: "INVALID_PAID_AT", message: "paidAt geçerli bir tarih olmalıdır." };
  }

  if (row.productCode != null && row.productCode !== "" && row.productCode !== "AKTUERYA_SAAS") {
    return { ok: false, status: 400, code: "INVALID_PRODUCT", message: "productCode AKTUERYA_SAAS olmalıdır." };
  }

  let customerPhone: string | null = null;
  if (typeof row.customerPhone === "string" && row.customerPhone.trim()) {
    customerPhone = row.customerPhone.trim();
  }

  return {
    ok: true,
    value: {
      externalOrderId,
      customerName,
      customerEmail: normalizeEmail(customerEmail),
      customerPhone,
      plan: planRaw,
      paidAt: new Date(paidAtMs),
      productCode: row.productCode == null || row.productCode === "" ? null : "AKTUERYA_SAAS",
    },
  };
}

function optionalPhone(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return normalizeTrPhone(raw);
  } catch {
    return null;
  }
}

async function sendFirstAccessMail(email: string): Promise<boolean> {
  const result = await requestPasswordReset(email);
  return result.status === 200;
}

export async function provisionAktueryaSaas(
  input: ProvisionRequest,
  deps: {
    repository: SaasProvisionRepository;
    now?: Date;
    sendFirstAccessMail?: (email: string) => Promise<boolean>;
  }
): Promise<ProvisionSuccess | ProvisionFailure> {
  const now = deps.now ?? new Date();
  const mailer = deps.sendFirstAccessMail ?? sendFirstAccessMail;
  const email = normalizeEmail(input.customerEmail);

  const existing = await deps.repository.findByOrderId(input.externalOrderId);
  if (existing) {
    return successFromRow(existing, true, false);
  }

  const user = await deps.repository.findUserByEmail(email);
  if (user?.deletedAt) {
    return {
      ok: false,
      status: 409,
      code: "ACCOUNT_UNAVAILABLE",
      message: "Bu e-posta ile provision tamamlanamadı.",
    };
  }
  if (user && user.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "ACCOUNT_INACTIVE",
      message: "Hesap aktif değil.",
    };
  }

  const decision = decideSaasWindow(input.plan, user?.subscription ?? null, now);
  const phone = optionalPhone(input.customerPhone ?? null);
  const phoneForCreate =
    phone && !(await deps.repository.isPhoneUsedByOther(phone, user?.id)) ? phone : null;

  const passwordHash = user ? null : await bcrypt.hash(randomBytes(32).toString("base64url"), 10);

  const applied = await deps.repository.apply({
    externalOrderId: input.externalOrderId,
    email,
    customerName: input.customerName,
    phoneNormalized: user ? null : phoneForCreate,
    passwordHash,
    paidAt: input.paidAt,
    plan: input.plan,
    decision,
  });

  if (applied.replay) {
    return successFromRow(applied.row, true, false);
  }

  let mailSent = false;
  if (applied.row.result === "CREATED") {
    try {
      mailSent = await mailer(email);
    } catch {
      console.error("[license-provision] first-access-mail failed");
      mailSent = false;
    }
  }

  return successFromRow(applied.row, false, mailSent);
}

function successFromRow(row: ProvisionLedgerRow, replay: boolean, mailSent: boolean): ProvisionSuccess {
  return {
    ok: true,
    idempotentReplay: replay,
    provisionStatus: "COMPLETED",
    result: row.result,
    userId: row.userId,
    subscriptionId: row.subscriptionId,
    plan: row.plan,
    startsAt: row.startsAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    mailSent,
  };
}
