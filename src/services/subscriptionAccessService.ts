/**
 * Abonelik / erişim profili — frontend plan kararı vermez; backend esas alınır.
 * Admin: DB role=ADMIN VEYA ADMIN_USER_EMAILS (geçiş dönemi).
 */

import type { UserRole, UserStatus } from "@prisma/client";
import { prisma } from "../prisma/index.js";
import {
  PAID_SUBSCRIPTION_PLANS,
  SAVE_ENABLED_PLANS,
  SINGLE_ACCOUNT_PLANS,
} from "./subscriptionPlans.js";

export { SAVE_ENABLED_PLANS, SINGLE_ACCOUNT_PLANS, PAID_SUBSCRIPTION_PLANS };

export interface UserAccessProfile {
  userId: string;
  email: string | null;
  name: string | null;
  role: UserRole;
  status: UserStatus;
  plan: string | null;
  subscriptionActive: boolean;
  subscriptionExpiresAt: string | null;
  subscriptionStartsAt: string | null;
  isTrial: boolean;
  creditBalance: number;
  canSaveCalculation: boolean;
  isDevelopmentAccess: boolean;
  isAdmin: boolean;
}

function parseAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_USER_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isDevelopmentSaveEnabled(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  return process.env.ENABLE_CALCULATION_SAVE === "true";
}

export function resolveCanSaveCalculation(params: {
  plan: string | null;
  subscriptionActive: boolean;
  isAdmin: boolean;
  isDevelopmentAccess: boolean;
}): boolean {
  if (params.isDevelopmentAccess || params.isAdmin) return true;
  if (!params.subscriptionActive || !params.plan) return false;
  if (SINGLE_ACCOUNT_PLANS.has(params.plan)) return false;
  return SAVE_ENABLED_PLANS.has(params.plan);
}

/** Geçiş dönemi: DB ADMIN veya env email listesi */
export function resolveIsAdmin(params: {
  role: UserRole;
  email: string | null;
}): boolean {
  if (params.role === "ADMIN") return true;
  const email = params.email?.toLowerCase() ?? null;
  if (!email) return false;
  return parseAdminEmails().has(email);
}

export async function getUserAccessProfile(
  userId: string,
  email?: string | null
): Promise<UserAccessProfile> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      name: true,
      role: true,
      status: true,
      deletedAt: true,
    },
  });

  const resolvedEmail = user?.email ?? email ?? null;
  const role = user?.role ?? "USER";
  const status = user?.deletedAt ? "PASSIVE" : user?.status ?? "ACTIVE";
  const isAdmin = resolveIsAdmin({ role, email: resolvedEmail });
  const isDevelopmentAccess = isDevelopmentSaveEnabled();
  let creditBalance = 0;
  try {
    const rows = await prisma.$queryRaw<Array<{ creditBalance: number }>>`
      SELECT "creditBalance" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    creditBalance = rows[0]?.creditBalance ?? 0;
  } catch {
    creditBalance = 0;
  }

  const sub = await prisma.subscription.findFirst({
    where: { userId },
    orderBy: { expiresAt: "desc" },
  });

  const subscriptionActive = sub != null && new Date(sub.expiresAt) >= new Date();
  const plan = sub?.plan ?? null;

  const canSaveCalculation = resolveCanSaveCalculation({
    plan: isAdmin ? "admin" : plan,
    subscriptionActive: isAdmin || subscriptionActive,
    isAdmin,
    isDevelopmentAccess,
  });

  return {
    userId,
    email: resolvedEmail,
    name: user?.name ?? null,
    role,
    status,
    plan: isAdmin ? "admin" : plan,
    subscriptionActive: isAdmin || subscriptionActive,
    subscriptionExpiresAt: sub?.expiresAt.toISOString() ?? null,
    subscriptionStartsAt: sub?.startsAt.toISOString() ?? null,
    isTrial: sub?.isTrial ?? false,
    creditBalance,
    canSaveCalculation,
    isDevelopmentAccess,
    isAdmin,
  };
}
