/**
 * Admin kullanıcı + abonelik yönetimi.
 */

import bcrypt from "bcrypt";
import type { Prisma, UserRole, UserStatus } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import { writeAdminAudit } from "./adminAuditService.js";
import { AdminServiceError } from "./adminErrors.js";
import { assertCanDemoteOrDeactivateAdmin } from "./adminLockoutGuard.js";
import { getAdminUserActivityBundle } from "./adminDashboardService.js";
import { normalizeAdminPlanInput } from "../subscriptionPlans.js";
import { normalizeEmail } from "../trial/phoneNormalize.js";
import { invalidateAccountState } from "../../middleware/authMiddleware.js";

const MIN_PASSWORD = 8;

export { AdminServiceError };

function publicUserSelect() {
  return {
    id: true,
    email: true,
    name: true,
    role: true,
    status: true,
    adminNote: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
    firstLoginAt: true,
    lastLoginAt: true,
    lastSeenAt: true,
  } as const;
}

async function readCreditBalance(userId: string): Promise<number> {
  try {
    const rows = await prisma.$queryRaw<Array<{ creditBalance: number }>>`
      SELECT "creditBalance" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return rows[0]?.creditBalance ?? 0;
  } catch {
    return 0;
  }
}

export type AdminUserListQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: UserStatus;
  role?: UserRole;
  plan?: string;
  isTrial?: boolean;
  sort?: "createdAt" | "lastLoginAt" | "email" | "name";
  order?: "asc" | "desc";
};

async function readTrialCreditsGranted(userId: string): Promise<number | null> {
  try {
    const rows = await prisma.$queryRaw<Array<{ trialCreditsGranted: number | null }>>`
      SELECT "trialCreditsGranted" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return rows[0]?.trialCreditsGranted ?? null;
  } catch {
    return null;
  }
}

export async function listAdminUsers(query: AdminUserListQuery) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const sort = query.sort ?? "createdAt";
  const order = query.order ?? "desc";

  const where: Prisma.UserWhereInput = {
    deletedAt: null,
  };

  if (query.status) where.status = query.status;
  if (query.role) where.role = query.role;
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { email: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
    ];
  }
  if (query.plan || query.isTrial != null) {
    where.subscriptions = {
      some: {
        ...(query.plan ? { plan: query.plan } : {}),
        ...(query.isTrial != null ? { isTrial: query.isTrial } : {}),
      },
    };
  }

  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        ...publicUserSelect(),
        subscriptions: {
          orderBy: { expiresAt: "desc" },
          take: 1,
          select: {
            plan: true,
            startsAt: true,
            expiresAt: true,
            isTrial: true,
          },
        },
        _count: { select: { savedCalculations: true } },
      },
      orderBy: { [sort]: order },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    items: await Promise.all(
      rows.map(async (u) => {
      const sub = u.subscriptions[0] ?? null;
      const [creditBalance, trialCreditsGranted] = await Promise.all([
        readCreditBalance(u.id),
        readTrialCreditsGranted(u.id),
      ]);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        plan: sub?.plan ?? null,
        isTrial: sub?.isTrial ?? false,
        creditBalance,
        trialCreditsGranted,
        subscriptionStartsAt: sub?.startsAt?.toISOString() ?? null,
        subscriptionExpiresAt: sub?.expiresAt?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
        firstLoginAt: u.firstLoginAt?.toISOString() ?? null,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
        savedCalculationCount: u._count.savedCalculations,
      };
    })
    ),
  };
}

export async function getAdminUserDetail(id: string) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      ...publicUserSelect(),
      subscriptions: {
        orderBy: { expiresAt: "desc" },
        select: {
          id: true,
          plan: true,
          startsAt: true,
          expiresAt: true,
          isTrial: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      _count: { select: { savedCalculations: true, sessions: true } },
    },
  });
  if (!user) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const activity = await getAdminUserActivityBundle(id);
  const creditBalance = await readCreditBalance(id);
  let trialCreditsGranted: number | null = null;
  try {
    const rows = await prisma.$queryRaw<Array<{ trialCreditsGranted: number | null }>>`
      SELECT "trialCreditsGranted" FROM "User" WHERE "id" = ${id} LIMIT 1
    `;
    trialCreditsGranted = rows[0]?.trialCreditsGranted ?? null;
  } catch {
    trialCreditsGranted = null;
  }
  let phone: string | null = null;
  try {
    const phoneRow = await prisma.user.findUnique({
      where: { id },
      select: { phoneNormalized: true },
    });
    phone = phoneRow?.phoneNormalized ?? null;
  } catch {
    phone = null;
  }

  const sub = user.subscriptions[0] ?? null;
  const isTrial = Boolean(sub?.isTrial);
  const creditsInitial =
    trialCreditsGranted != null && trialCreditsGranted > 0
      ? trialCreditsGranted
      : isTrial
        ? 10
        : 0;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone,
    role: user.role,
    status: user.status,
    adminNote: user.adminNote,
    creditBalance,
    trialCreditsGranted: creditsInitial,
    trialCreditsUsed: isTrial ? Math.max(0, creditsInitial - creditBalance) : 0,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    firstLoginAt: user.firstLoginAt?.toISOString() ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
    savedCalculationCount: user._count.savedCalculations,
    sessionCount: user._count.sessions,
    subscriptions: user.subscriptions.map((s) => ({
      id: s.id,
      plan: s.plan,
      startsAt: s.startsAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isTrial: s.isTrial,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      active: s.expiresAt >= new Date(),
    })),
    ...activity,
  };
}

export type CreateAdminUserInput = {
  name?: string | null;
  email: string;
  password: string;
  role?: UserRole;
  status?: UserStatus;
  plan?: string;
  isTrial?: boolean;
  startsAt?: string | Date | null;
  expiresAt?: string | Date | null;
  adminNote?: string | null;
  creditBalance?: number;
};

export async function createAdminUser(
  adminUserId: string,
  input: CreateAdminUserInput,
  sessionId?: string | null
) {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new AdminServiceError("Geçerli e-posta gerekli.", 400, "INVALID_EMAIL");
  }
  if (!input.password || input.password.length < MIN_PASSWORD) {
    throw new AdminServiceError("Parola en az 8 karakter olmalı.", 400, "INVALID_PASSWORD");
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    throw new AdminServiceError("E-posta zaten kayıtlı.", 409, "EMAIL_EXISTS");
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  let startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
  let expiresAt = input.expiresAt
    ? new Date(input.expiresAt)
    : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const plan = normalizeAdminPlanInput(input.plan);
  const isTrial = Boolean(input.isTrial);
  let creditBalance =
    typeof input.creditBalance === "number" && Number.isFinite(input.creditBalance)
      ? Math.max(0, Math.floor(input.creditBalance))
      : 0;
  let trialCreditsGranted: number | null = null;

  if (isTrial) {
    const { computeTrialExpiresAt } = await import("../trial/trialConfig.js");
    const { getSalesSetting } = await import("../settings/appSettingsService.js");
    const sales = await getSalesSetting();
    expiresAt = computeTrialExpiresAt(startsAt, sales.demoDurationDays);
    creditBalance = sales.demoCredits;
    trialCreditsGranted = sales.demoCredits;
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name: input.name?.trim() || null,
      role: input.role ?? "USER",
      status: input.status ?? "ACTIVE",
      adminNote: input.adminNote?.trim() || null,
      subscriptions: {
        create: { plan, startsAt, expiresAt, isTrial },
      },
    },
    select: publicUserSelect(),
  });
  if (creditBalance > 0 || trialCreditsGranted != null) {
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          creditBalance,
          ...(trialCreditsGranted != null ? { trialCreditsGranted } : {}),
        },
      });
    } catch {
      // kolonlar migration uygulanmadan yoksa yoksay
    }
  }

  if (isTrial) {
    trackEventAsync({
      type: AnalyticsEventType.TRIAL_STARTED,
      userId: user.id,
      sessionId,
      props: { source: "admin", initialCredits: creditBalance },
    });
  }
  trackEventAsync({
    type: AnalyticsEventType.USER_CREATED,
    userId: user.id,
    sessionId,
    props: { createdByAdmin: true, role: user.role, plan, isTrial },
  });

  await writeAdminAudit({
    adminUserId,
    action: "USER_CREATED",
    targetType: "USER",
    targetId: user.id,
    sessionId,
    metadata: { email: user.email, role: user.role, plan, isTrial },
  });

  /* Her yeni kullanıcıya hoş geldin e-postası: giriş bilgisi + şifre belirleme bağlantısı (7 gün). */
  let welcomeMailSent = false;
  if ((input.status ?? "ACTIVE") === "ACTIVE") {
    try {
      const { createPasswordSetupLink, appLoginUrl } = await import("../passwordResetService.js");
      const { deliverWelcomeMail } = await import("../auth/welcomeMail.js");
      const linkValidDays = 7;
      const setupLink = await createPasswordSetupLink(user.id, linkValidDays * 24 * 60 * 60 * 1000);
      welcomeMailSent = await deliverWelcomeMail({
        to: user.email,
        name: input.name?.trim() || null,
        isTrial,
        expiresAt,
        setupLink,
        loginUrl: appLoginUrl(),
        linkValidDays,
      });
    } catch {
      console.error("[admin] welcome mail failed");
    }
  }

  /* Yöneticiye bilgi e-postası (arka planda; beklemeden). */
  void import("../auth/welcomeMail.js")
    .then(({ deliverNewUserNotice }) =>
      deliverNewUserNotice({
        source: "admin",
        name: input.name?.trim() || null,
        email: user.email,
        isTrial,
        expiresAt,
        welcomeMailSent,
      })
    )
    .catch(() => undefined);

  const detail = await getAdminUserDetail(user.id);
  return Object.assign(detail, { welcomeMailSent });
}

export type PatchAdminUserInput = {
  name?: string | null;
  email?: string;
  role?: UserRole;
  status?: UserStatus;
  adminNote?: string | null;
  password?: string;
  creditBalance?: number;
};

export async function patchAdminUser(
  adminUserId: string,
  targetId: string,
  input: PatchAdminUserInput,
  sessionId?: string | null
) {
  const existing = await prisma.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { id: true, role: true, status: true, name: true, email: true },
  });
  if (!existing) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  await assertCanDemoteOrDeactivateAdmin({
    actorUserId: adminUserId,
    targetUserId: targetId,
    nextRole: input.role,
    nextStatus: input.status,
  });

  const noteOnly =
    input.adminNote !== undefined &&
    input.name === undefined &&
    input.email === undefined &&
    input.role === undefined &&
    input.status === undefined &&
    input.password === undefined &&
    input.creditBalance === undefined;

  const data: Prisma.UserUpdateInput = {};
  if (input.name !== undefined) data.name = input.name?.trim() || null;
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new AdminServiceError("Geçerli e-posta gerekli.", 400, "INVALID_EMAIL");
    }
    if (email !== existing.email) {
      const taken = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (taken) {
        throw new AdminServiceError("E-posta zaten kayıtlı.", 409, "EMAIL_EXISTS");
      }
      data.email = email;
    }
  }
  if (input.role !== undefined) data.role = input.role;
  if (input.status !== undefined) {
    data.status = input.status;
    invalidateAccountState(targetId);
  }
  if (input.adminNote !== undefined) data.adminNote = input.adminNote?.trim() || null;
  if (input.creditBalance !== undefined) {
    const bal = Math.floor(Number(input.creditBalance));
    if (!Number.isFinite(bal) || bal < 0) {
      throw new AdminServiceError("Geçersiz kredi bakiyesi.", 400, "INVALID_CREDIT");
    }
    try {
      await prisma.user.update({
        where: { id: targetId },
        data: { creditBalance: bal },
      });
    } catch {
      throw new AdminServiceError(
        "Kredi bakiyesi alanı henüz veritabanında yok. Faz 3 migration uygulanmalı.",
        503,
        "MIGRATION_REQUIRED"
      );
    }
  }
  if (input.password !== undefined) {
    if (input.password.length < MIN_PASSWORD) {
      throw new AdminServiceError("Parola en az 8 karakter olmalı.", 400, "INVALID_PASSWORD");
    }
    data.passwordHash = await bcrypt.hash(input.password, 10);
  }

  await prisma.user.update({ where: { id: targetId }, data });

  trackEventAsync({
    type: AnalyticsEventType.USER_UPDATED,
    userId: targetId,
    sessionId,
    props: {
      updatedByAdmin: true,
      fields: Object.keys(input).filter((k) => k !== "password"),
    },
  });

  await writeAdminAudit({
    adminUserId,
    action: noteOnly ? "ADMIN_NOTE_UPDATED" : "USER_UPDATED",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: {
      before: {
        role: existing.role,
        status: existing.status,
        name: existing.name,
        email: existing.email,
      },
      fields: Object.keys(input).filter((k) => k !== "password"),
      passwordChanged: Boolean(input.password),
      roleChanged: input.role !== undefined && input.role !== existing.role,
      statusChanged: input.status !== undefined && input.status !== existing.status,
      emailChanged: Boolean(data.email),
    },
  });

  return getAdminUserDetail(targetId);
}

export async function deactivateAdminUser(
  adminUserId: string,
  targetId: string,
  sessionId?: string | null
) {
  const existing = await prisma.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!existing) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  await assertCanDemoteOrDeactivateAdmin({
    actorUserId: adminUserId,
    targetUserId: targetId,
    nextStatus: "PASSIVE",
  });

  await prisma.user.update({
    where: { id: targetId },
    data: { status: "PASSIVE" },
  });
  invalidateAccountState(targetId);
  trackEventAsync({
    type: AnalyticsEventType.USER_UPDATED,
    userId: targetId,
    sessionId,
    props: { updatedByAdmin: true, fields: ["status"], status: "PASSIVE" },
  });
  await writeAdminAudit({
    adminUserId,
    action: "USER_DEACTIVATED",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: { beforeStatus: existing.status },
  });
  return getAdminUserDetail(targetId);
}

/**
 * Kullanıcıyı veri tabanından kalıcı olarak siler (geri alınamaz).
 * Bağlı kayıtlar (dosyalar, oturumlar, destek talepleri, abonelikler…) veri tabanı kuralıyla birlikte silinir;
 * kullanım istatistiklerindeki satırlar isimsiz kalır. Demo kimlik kaydı (e-posta/telefon) da silinir.
 * Kendi hesabınız ve yönetici hesapları silinemez.
 */
export async function deleteAdminUserPermanently(adminUserId: string, targetId: string, sessionId?: string | null) {
  if (adminUserId === targetId) {
    throw new AdminServiceError("Kendi hesabınızı silemezsiniz.", 400, "CANNOT_DELETE_SELF");
  }
  const existing = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!existing) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }
  if (existing.role === "ADMIN") {
    throw new AdminServiceError("Yönetici hesapları silinemez. Önce yöneticiliğini kaldırın.", 400, "CANNOT_DELETE_ADMIN");
  }

  const email = existing.email ? normalizeEmail(existing.email) : null;
  await prisma.$transaction([
    prisma.demoIdentity.deleteMany({ where: { OR: [{ userId: targetId }, ...(email ? [{ emailNormalized: email }] : [])] } }),
    prisma.user.delete({ where: { id: targetId } }),
  ]);
  invalidateAccountState(targetId);

  await writeAdminAudit({
    adminUserId,
    action: "USER_DELETED",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: { email: existing.email, name: existing.name },
  });
}

export type PatchSubscriptionInput = {
  plan?: string;
  isTrial?: boolean;
  startsAt?: string | Date | null;
  expiresAt?: string | Date | null;
  /** true ise yeni satır oluşturur; aksi halde en güncel aboneliği günceller */
  createNew?: boolean;
};

export async function patchAdminSubscription(
  adminUserId: string,
  targetUserId: string,
  input: PatchSubscriptionInput,
  sessionId?: string | null
) {
  const user = await prisma.user.findFirst({
    where: { id: targetUserId, deletedAt: null },
    select: { id: true },
  });
  if (!user) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const current = await prisma.subscription.findFirst({
    where: { userId: targetUserId },
    orderBy: { expiresAt: "desc" },
  });

  const before = current
    ? {
        plan: current.plan,
        isTrial: current.isTrial,
        startsAt: current.startsAt.toISOString(),
        expiresAt: current.expiresAt.toISOString(),
      }
    : null;

  const plan = input.plan != null ? normalizeAdminPlanInput(input.plan) : current?.plan || "monthly";
  const isTrial = input.isTrial != null ? Boolean(input.isTrial) : current?.isTrial ?? false;
  const startsAt = input.startsAt
    ? new Date(input.startsAt)
    : current?.startsAt ?? new Date();
  const expiresAt = input.expiresAt
    ? new Date(input.expiresAt)
    : current?.expiresAt ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

  let sub;
  if (!current || input.createNew) {
    sub = await prisma.subscription.create({
      data: { userId: targetUserId, plan, startsAt, expiresAt, isTrial },
    });
  } else {
    sub = await prisma.subscription.update({
      where: { id: current.id },
      data: { plan, startsAt, expiresAt, isTrial },
    });
  }

  const after = {
    plan: sub.plan,
    isTrial: sub.isTrial,
    startsAt: sub.startsAt.toISOString(),
    expiresAt: sub.expiresAt.toISOString(),
  };

  trackEventAsync({
    type: AnalyticsEventType.SUBSCRIPTION_CHANGED,
    userId: targetUserId,
    sessionId,
    props: { before, after },
  });

  await writeAdminAudit({
    adminUserId,
    action: "SUBSCRIPTION_CHANGED",
    targetType: "SUBSCRIPTION",
    targetId: sub.id,
    sessionId,
    metadata: { userId: targetUserId, before, after },
  });

  return getAdminUserDetail(targetUserId);
}

/** Admin trial kredi artırımı (+5 / +10) */
export async function adjustAdminUserCredits(
  adminUserId: string,
  targetId: string,
  delta: number,
  sessionId?: string | null
) {
  const d = Math.floor(Number(delta));
  if (!Number.isFinite(d) || d === 0) {
    throw new AdminServiceError("Geçerli kredi delta gerekli.", 400, "INVALID_DELTA");
  }
  const existing = await prisma.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { id: true },
  });
  if (!existing) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const before = await readCreditBalance(targetId);
  let grantedBefore: number | null = null;
  try {
    const rows = await prisma.$queryRaw<Array<{ trialCreditsGranted: number | null }>>`
      SELECT "trialCreditsGranted" FROM "User" WHERE "id" = ${targetId} LIMIT 1
    `;
    grantedBefore = rows[0]?.trialCreditsGranted ?? null;
  } catch {
    grantedBefore = null;
  }

  const afterBal = Math.max(0, before + d);
  const afterGranted =
    d > 0 ? Math.max(grantedBefore ?? before, 0) + d : grantedBefore;

  try {
    await prisma.user.update({
      where: { id: targetId },
      data: {
        creditBalance: afterBal,
        ...(afterGranted != null ? { trialCreditsGranted: afterGranted } : {}),
      },
    });
  } catch {
    await prisma.$executeRaw`
      UPDATE "User" SET "creditBalance" = ${afterBal} WHERE "id" = ${targetId}
    `;
  }

  trackEventAsync({
    type: AnalyticsEventType.TRIAL_CREDIT_ADJUSTED,
    userId: targetId,
    sessionId,
    props: { before, after: afterBal, delta: d },
  });

  await writeAdminAudit({
    adminUserId,
    action: "TRIAL_CREDIT_ADJUSTED",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: { before, after: afterBal, delta: d },
  });

  return getAdminUserDetail(targetId);
}

/** Demo uzat: süre + kredi tek transaction */
export async function extendAdminTrial(
  adminUserId: string,
  targetId: string,
  input: { addedDays: number; addedCredits: number },
  sessionId?: string | null
) {
  const {
    computeExtendedExpiresAt,
    validateTrialExtendInput,
  } = await import("../trial/adminTrialDomain.js");

  const addedDays = Math.floor(Number(input.addedDays));
  const addedCredits = Math.floor(Number(input.addedCredits));
  const validationError = validateTrialExtendInput(addedDays, addedCredits);
  if (validationError) {
    throw new AdminServiceError(validationError, 400, "INVALID_EXTEND");
  }

  const user = await prisma.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { id: true },
  });
  if (!user) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const sub = await prisma.subscription.findFirst({
    where: { userId: targetId },
    orderBy: { expiresAt: "desc" },
  });
  if (!sub || !sub.isTrial) {
    throw new AdminServiceError(
      "Bu işlem yalnızca deneme (demo) kullanıcıları için geçerlidir.",
      409,
      "NOT_TRIAL"
    );
  }

  const previousExpiresAt = sub.expiresAt;
  const previousCreditBalance = await readCreditBalance(targetId);
  const now = new Date();
  const newExpiresAt = computeExtendedExpiresAt(previousExpiresAt, addedDays, now);
  const newCreditBalance = previousCreditBalance + addedCredits;

  let grantedBefore: number | null = null;
  try {
    const rows = await prisma.$queryRaw<Array<{ trialCreditsGranted: number | null }>>`
      SELECT "trialCreditsGranted" FROM "User" WHERE "id" = ${targetId} LIMIT 1
    `;
    grantedBefore = rows[0]?.trialCreditsGranted ?? null;
  } catch {
    grantedBefore = null;
  }
  const newGranted =
    addedCredits > 0
      ? Math.max(grantedBefore ?? previousCreditBalance, 0) + addedCredits
      : grantedBefore;

  await prisma.$transaction(async (tx) => {
    await tx.subscription.update({
      where: { id: sub.id },
      data: { expiresAt: newExpiresAt },
    });
    try {
      await tx.user.update({
        where: { id: targetId },
        data: {
          creditBalance: newCreditBalance,
          ...(newGranted != null ? { trialCreditsGranted: newGranted } : {}),
        },
      });
    } catch {
      await tx.$executeRaw`
        UPDATE "User" SET "creditBalance" = ${newCreditBalance} WHERE "id" = ${targetId}
      `;
    }
  });

  trackEventAsync({
    type: AnalyticsEventType.TRIAL_EXTENDED,
    userId: targetId,
    sessionId,
    props: {
      previousExpiresAt: previousExpiresAt.toISOString(),
      newExpiresAt: newExpiresAt.toISOString(),
      previousCreditBalance,
      newCreditBalance,
      addedDays,
      addedCredits,
    },
  });

  await writeAdminAudit({
    adminUserId,
    action: "TRIAL_EXTENDED",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: {
      targetUserId: targetId,
      previousExpiresAt: previousExpiresAt.toISOString(),
      newExpiresAt: newExpiresAt.toISOString(),
      previousCreditBalance,
      newCreditBalance,
      addedDays,
      addedCredits,
    },
  });

  return getAdminUserDetail(targetId);
}

/** Demo → monthly/yearly profesyonel (ücretli) abonelik */
export async function convertAdminTrialToPaid(
  adminUserId: string,
  targetId: string,
  input: { plan: "monthly" | "yearly"; startsAt?: string },
  sessionId?: string | null
) {
  const { computePaidExpiresAt, parseAdminDateOnly, todayUtcDateOnly } = await import(
    "../trial/adminTrialDomain.js"
  );

  const planRaw = String(input.plan ?? "").toLowerCase();
  if (planRaw !== "monthly" && planRaw !== "yearly") {
    throw new AdminServiceError("Paket aylık veya yıllık olmalı.", 400, "INVALID_PLAN");
  }
  const plan = planRaw as "monthly" | "yearly";

  let startsAt: Date;
  try {
    startsAt = input.startsAt?.trim()
      ? parseAdminDateOnly(input.startsAt.trim())
      : parseAdminDateOnly(todayUtcDateOnly());
  } catch {
    throw new AdminServiceError("Geçerli başlangıç tarihi girin (YYYY-MM-DD).", 400, "INVALID_DATE");
  }
  const expiresAt = computePaidExpiresAt(startsAt, plan);

  const user = await prisma.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { id: true },
  });
  if (!user) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const sub = await prisma.subscription.findFirst({
    where: { userId: targetId },
    orderBy: { expiresAt: "desc" },
  });
  if (!sub || !sub.isTrial) {
    throw new AdminServiceError(
      "Bu işlem yalnızca deneme (demo) kullanıcıları için geçerlidir.",
      409,
      "NOT_TRIAL"
    );
  }

  const oldPlan = sub.plan;
  const oldIsTrial = sub.isTrial;
  const oldExpiresAt = sub.expiresAt;
  const previousCreditBalance = await readCreditBalance(targetId);

  // Kalan demo kredisini ücretli hak olarak taşıma — bakiye 0; geçmiş trialCreditsGranted / analytics korunur.
  await prisma.$transaction(async (tx) => {
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        plan,
        isTrial: false,
        startsAt,
        expiresAt,
      },
    });
    try {
      await tx.user.update({
        where: { id: targetId },
        data: { creditBalance: 0 },
      });
    } catch {
      await tx.$executeRaw`
        UPDATE "User" SET "creditBalance" = 0 WHERE "id" = ${targetId}
      `;
    }
  });

  trackEventAsync({
    type: AnalyticsEventType.TRIAL_CONVERTED,
    userId: targetId,
    sessionId,
    props: {
      oldPlan,
      newPlan: plan,
      oldIsTrial,
      newIsTrial: false,
      oldExpiresAt: oldExpiresAt.toISOString(),
      newExpiresAt: expiresAt.toISOString(),
      previousCreditBalance,
    },
  });

  await writeAdminAudit({
    adminUserId,
    action: "TRIAL_CONVERTED_TO_PAID",
    targetType: "USER",
    targetId,
    sessionId,
    metadata: {
      targetUserId: targetId,
      oldPlan,
      newPlan: plan,
      oldIsTrial,
      newIsTrial: false,
      oldExpiresAt: oldExpiresAt.toISOString(),
      newExpiresAt: expiresAt.toISOString(),
      previousCreditBalance,
      newCreditBalance: 0,
    },
  });

  return getAdminUserDetail(targetId);
}
