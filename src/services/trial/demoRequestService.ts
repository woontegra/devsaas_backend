/**
 * Demo talep — email + telefon unique, 7 gün + 10 kredi.
 */

import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import {
  isValidEmail,
  normalizeEmail,
  normalizeTrPhone,
  PhoneNormalizeError,
} from "./phoneNormalize.js";
import { getSalesSetting } from "../settings/appSettingsService.js";
import { computeTrialExpiresAt } from "./trialConfig.js";

export class DemoRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "DemoRequestError";
  }
}

const DEMO_ALREADY_USED_MESSAGE =
  "Bu e-posta adresi veya telefon numarası ile daha önce deneme hesabı oluşturulmuştur. Her kullanıcı yalnızca bir kez deneme hakkından yararlanabilir.";

export type CreateDemoInput = {
  email: string;
  phone: string;
  password: string;
  name?: string | null;
};

export async function createDemoAccount(input: CreateDemoInput): Promise<{
  userId: string;
  email: string;
  trial: {
    durationDays: number;
    initialCredits: number;
    startsAt: string;
    expiresAt: string;
  };
}> {
  if (!isValidEmail(input.email)) {
    throw new DemoRequestError("Geçerli bir e-posta adresi girin.", 400, "INVALID_EMAIL");
  }
  const providedPassword = typeof input.password === "string" ? input.password : "";
  if (providedPassword && providedPassword.length < 8) {
    throw new DemoRequestError("Parola en az 8 karakter olmalı.", 400, "INVALID_PASSWORD");
  }

  let phoneNormalized: string;
  try {
    phoneNormalized = normalizeTrPhone(input.phone);
  } catch (e) {
    const msg = e instanceof PhoneNormalizeError ? e.message : "Geçerli telefon girin.";
    throw new DemoRequestError(msg, 400, "INVALID_PHONE");
  }

  const sales = await getSalesSetting();
  if (!sales.demoRequestsEnabled) {
    throw new DemoRequestError("Demo talebi şu an kapalıdır.", 403, "DEMO_CLOSED");
  }

  const email = normalizeEmail(input.email);
  const startsAt = new Date();
  const expiresAt = computeTrialExpiresAt(startsAt, sales.demoDurationDays);
  const durationDays = sales.demoDurationDays;
  const initialCredits = sales.demoCredits;
  const passwordHash = await bcrypt.hash(
    providedPassword.length >= 8 ? providedPassword : randomBytes(24).toString("base64url"),
    10
  );
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : null;

  // Pre-check for clearer error (unique also protects races)
  const dup = await findDemoDuplicate(email, phoneNormalized);
  if (dup) {
    throw new DemoRequestError(DEMO_ALREADY_USED_MESSAGE, 409, "DEMO_ALREADY_USED");
  }

  try {
    const user = await prisma.$transaction(async (tx) => {
      // Identity ledger first — unique email + unique phone
      await tx.demoIdentity.create({
        data: {
          emailNormalized: email,
          phoneNormalized,
        },
      });

      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          name,
          role: "USER",
          status: "ACTIVE",
          phoneNormalized,
          creditBalance: initialCredits,
          trialCreditsGranted: initialCredits,
          subscriptions: {
            create: {
              plan: "monthly",
              startsAt,
              expiresAt,
              isTrial: true,
            },
          },
        },
        select: { id: true, email: true },
      });

      await tx.demoIdentity.update({
        where: { emailNormalized: email },
        data: { userId: created.id },
      });

      return created;
    });

    trackEventAsync({
      type: AnalyticsEventType.TRIAL_STARTED,
      userId: user.id,
      props: {
        durationDays,
        initialCredits,
      },
    });
    trackEventAsync({
      type: AnalyticsEventType.USER_CREATED,
      userId: user.id,
      props: { source: "demo", plan: "monthly", isTrial: true },
    });
    /* Yöneticiye bilgi e-postası (arka planda; beklemeden). */
    void import("../auth/welcomeMail.js")
      .then(({ deliverNewUserNotice }) =>
        deliverNewUserNotice({
          source: "demo",
          name: name ?? null,
          email: user.email,
          phone: typeof input.phone === "string" ? input.phone : null,
          isTrial: true,
          expiresAt,
        })
      )
      .catch(() => undefined);

    return {
      userId: user.id,
      email: user.email,
      trial: {
        durationDays,
        initialCredits,
        startsAt: startsAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new DemoRequestError(DEMO_ALREADY_USED_MESSAGE, 409, "DEMO_ALREADY_USED");
    }
    // Soft columns missing
    const msg = e instanceof Error ? e.message : String(e);
    if (/DemoIdentity|phoneNormalized|trialCreditsGranted|does not exist/i.test(msg)) {
      throw new DemoRequestError(
        "Demo sistemi henüz veritabanına uygulanmadı. Migration bekleniyor.",
        503,
        "DEMO_SCHEMA_PENDING"
      );
    }
    throw e;
  }
}

async function findDemoDuplicate(email: string, phoneNormalized: string): Promise<boolean> {
  try {
    const hit = await prisma.demoIdentity.findFirst({
      where: {
        OR: [{ emailNormalized: email }, { phoneNormalized }],
      },
      select: { id: true },
    });
    if (hit) return true;
  } catch {
    // table missing — fallback to user columns
  }
  try {
    const userHit = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { phoneNormalized }],
      },
      select: { id: true },
    });
    return Boolean(userHit);
  } catch {
    const byEmail = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    return Boolean(byEmail);
  }
}

export async function getPublicTrialConfig() {
  const sales = await getSalesSetting();
  return {
    durationDays: sales.demoDurationDays,
    initialCredits: sales.demoCredits,
  };
}

export type AdminDemoRequestItem = {
  id: string;
  name: string | null;
  email: string;
  phone: string;
  createdAt: string;
  userId: string | null;
  isTrial: boolean;
  trialCreditsGranted: number | null;
  creditBalance: number | null;
  expiresAt: string | null;
};

export function mapAdminDemoRequest(row: {
  id: string;
  emailNormalized: string;
  phoneNormalized: string;
  userId: string | null;
  createdAt: Date;
  user: {
    name: string | null;
    email: string;
    phoneNormalized: string | null;
    creditBalance: number | null;
    trialCreditsGranted: number | null;
    isTrial: boolean;
    expiresAt: Date | null;
  } | null;
}): AdminDemoRequestItem {
  return {
    id: row.id,
    name: row.user?.name ?? null,
    email: row.user?.email ?? row.emailNormalized,
    phone: row.user?.phoneNormalized ?? row.phoneNormalized,
    createdAt: row.createdAt.toISOString(),
    userId: row.userId,
    isTrial: row.user?.isTrial ?? false,
    trialCreditsGranted: row.user?.trialCreditsGranted ?? null,
    creditBalance: row.user?.creditBalance ?? null,
    expiresAt: row.user?.expiresAt ? row.user.expiresAt.toISOString() : null,
  };
}

export async function listAdminDemoRequests(): Promise<AdminDemoRequestItem[]> {
  const identities = await prisma.demoIdentity.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const userIds = identities.map((row) => row.userId).filter((id): id is string => Boolean(id));
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: {
          id: true,
          name: true,
          email: true,
          phoneNormalized: true,
          creditBalance: true,
          trialCreditsGranted: true,
          subscriptions: {
            orderBy: { expiresAt: "desc" },
            take: 1,
            select: { isTrial: true, expiresAt: true },
          },
        },
      })
    : [];
  const byId = new Map(users.map((user) => [user.id, user]));
  return identities.map((row) => {
    const user = row.userId ? byId.get(row.userId) : undefined;
    const sub = user?.subscriptions[0];
    return mapAdminDemoRequest({
      id: row.id,
      emailNormalized: row.emailNormalized,
      phoneNormalized: row.phoneNormalized,
      userId: row.userId,
      createdAt: row.createdAt,
      user: user
        ? {
            name: user.name,
            email: user.email,
            phoneNormalized: user.phoneNormalized,
            creditBalance: user.creditBalance,
            trialCreditsGranted: user.trialCreditsGranted,
            isTrial: Boolean(sub?.isTrial),
            expiresAt: sub?.expiresAt ?? null,
          }
        : null,
    });
  });
}
