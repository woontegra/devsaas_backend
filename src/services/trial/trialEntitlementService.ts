/**
 * Trial entitlement + idempotent kredi tüketimi.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import {
  TRIAL_DURATION_DAYS,
  TRIAL_INITIAL_CREDITS,
  trialDaysRemaining,
  type TrialBlockReason,
} from "./trialConfig.js";

export class TrialEntitlementError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: TrialBlockReason extends null ? string : string
  ) {
    super(message);
    this.name = "TrialEntitlementError";
  }
}

export type TrialEntitlementView = {
  isTrial: boolean;
  active: boolean;
  blockReason: TrialBlockReason;
  startsAt: string | null;
  expiresAt: string | null;
  daysRemaining: number;
  creditsRemaining: number;
  creditsInitial: number;
  creditsUsed: number;
  durationDays: number;
};

type Tx = Prisma.TransactionClient;

async function readUserCredits(tx: Tx | typeof prisma, userId: string): Promise<{
  creditBalance: number;
  trialCreditsGranted: number | null;
}> {
  try {
    const rows = await tx.$queryRaw<
      Array<{ creditBalance: number; trialCreditsGranted: number | null }>
    >`
      SELECT "creditBalance", "trialCreditsGranted" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return {
      creditBalance: rows[0]?.creditBalance ?? 0,
      trialCreditsGranted: rows[0]?.trialCreditsGranted ?? null,
    };
  } catch {
    const rows = await tx.$queryRaw<Array<{ creditBalance: number }>>`
      SELECT "creditBalance" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return { creditBalance: rows[0]?.creditBalance ?? 0, trialCreditsGranted: null };
  }
}

export async function getTrialEntitlement(userId: string): Promise<TrialEntitlementView> {
  const sub = await prisma.subscription.findFirst({
    where: { userId },
    orderBy: { expiresAt: "desc" },
  });
  const credits = await readUserCredits(prisma, userId);
  const isTrial = Boolean(sub?.isTrial);
  const now = new Date();
  const expiresAt = sub?.expiresAt ?? null;
  const startsAt = sub?.startsAt ?? null;
  const timeOk = expiresAt != null && expiresAt.getTime() > now.getTime();
  const creditsInitial =
    credits.trialCreditsGranted != null && credits.trialCreditsGranted > 0
      ? credits.trialCreditsGranted
      : isTrial
        ? TRIAL_INITIAL_CREDITS
        : 0;
  const creditsRemaining = credits.creditBalance;
  const creditsUsed = Math.max(0, creditsInitial - creditsRemaining);

  let blockReason: TrialBlockReason = null;
  let active = false;
  // Demo: 7 gün boyunca sınırsız hesap — kredi sınırı kaldırıldı, yalnızca süre bakılır.
  if (isTrial) {
    if (!timeOk) blockReason = "TRIAL_EXPIRED";
    else active = true;
  }

  return {
    isTrial,
    active,
    blockReason,
    startsAt: startsAt?.toISOString() ?? null,
    expiresAt: expiresAt?.toISOString() ?? null,
    daysRemaining: expiresAt ? trialDaysRemaining(expiresAt, now) : 0,
    creditsRemaining,
    creditsInitial,
    creditsUsed,
    durationDays: TRIAL_DURATION_DAYS,
  };
}

/** Ücretli monthly/yearly — kredi tüketmez */
export function isPaidUnlimitedPlan(plan: string | null | undefined, isTrial: boolean): boolean {
  if (isTrial) return false;
  const p = (plan ?? "").toLowerCase();
  return p === "monthly" || p === "yearly" || p === "pro" || p === "admin";
}

/** Aynı fingerprint için daha önce kredi düşülmüş mü? */
export async function hasTrialCreditConsumption(params: {
  userId: string;
  calculationType: string;
  calculationId: string;
  inputFingerprint: string;
}): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "TrialCreditConsumption"
      WHERE "userId" = ${params.userId}
        AND "calculationType" = ${params.calculationType}
        AND "calculationId" = ${params.calculationId}
        AND "inputFingerprint" = ${params.inputFingerprint}
      LIMIT 1
    `;
    return rows.length > 0;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/TrialCreditConsumption|does not exist/i.test(msg)) {
      console.error("[trial] TrialCreditConsumption missing — migration required");
      throw new TrialEntitlementError(
        "Demo kredi altyapısı henüz hazır değil.",
        503,
        "TRIAL_LEDGER_UNAVAILABLE"
      );
    }
    throw e;
  }
}

/**
 * Başarılı parasal sonuç sonrası 1 kredi düş.
 * Idempotency: UNIQUE(userId, calculationType, calculationId, inputFingerprint)
 * Trial değilse no-op.
 */
export async function consumeTrialCreditForFingerprint(params: {
  userId: string;
  calculationId: string;
  calculationType: string;
  inputFingerprint: string;
}): Promise<{ consumed: boolean; remaining: number }> {
  const sub = await prisma.subscription.findFirst({
    where: { userId: params.userId },
    orderBy: { expiresAt: "desc" },
  });
  if (!sub?.isTrial) {
    return { consumed: false, remaining: (await readUserCredits(prisma, params.userId)).creditBalance };
  }

  const now = new Date();
  if (sub.expiresAt.getTime() <= now.getTime()) {
    await emitTrialExpiredOnce(params.userId);
    throw new TrialEntitlementError("Deneme süreniz sona erdi.", 403, "TRIAL_EXPIRED");
  }

  if (!params.inputFingerprint || params.inputFingerprint.length < 16) {
    throw new TrialEntitlementError("Geçersiz hesaplama parmak izi.", 400, "INVALID_INPUT_FINGERPRINT");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const ledgerId = `tcc_${params.userId.slice(0, 8)}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      try {
        await tx.$executeRaw`
          INSERT INTO "TrialCreditConsumption"
            ("id", "userId", "calculationType", "calculationId", "inputFingerprint", "consumedAt")
          VALUES
            (${ledgerId}, ${params.userId}, ${params.calculationType}, ${params.calculationId}, ${params.inputFingerprint}, ${now})
        `;
      } catch (insertErr) {
        const msg = insertErr instanceof Error ? insertErr.message : String(insertErr);
        // Unique violation → aynı fingerprint için ikinci tüketim yok
        if (
          insertErr instanceof Prisma.PrismaClientKnownRequestError &&
          insertErr.code === "P2002"
        ) {
          const c = await readUserCredits(tx, params.userId);
          return { consumed: false, remaining: c.creditBalance };
        }
        if (/unique|duplicate|TrialCreditConsumption_idempotency/i.test(msg)) {
          const c = await readUserCredits(tx, params.userId);
          return { consumed: false, remaining: c.creditBalance };
        }
        throw insertErr;
      }

      const decremented = await tx.$executeRaw`
        UPDATE "User"
        SET "creditBalance" = "creditBalance" - 1
        WHERE "id" = ${params.userId}
          AND "creditBalance" > 0
      `;
      if (Number(decremented) === 0) {
        throw new TrialEntitlementError(
          "Demo hesaplama krediniz tükendi.",
          403,
          "TRIAL_CREDITS_EXHAUSTED"
        );
      }

      // Legacy işaret — opsiyonel; fingerprint ledger asıl kaynak
      try {
        await tx.$executeRaw`
          UPDATE "SavedCalculation"
          SET "trialCreditConsumedAt" = COALESCE("trialCreditConsumedAt", ${now})
          WHERE "id" = ${params.calculationId}
        `;
      } catch {
        /* SavedCalculation yoksa veya kolon yoksa ignore */
      }

      const after = await readUserCredits(tx, params.userId);
      return { consumed: true, remaining: after.creditBalance };
    });
  } catch (e) {
    if (e instanceof TrialEntitlementError) {
      if (e.code === "TRIAL_CREDITS_EXHAUSTED") {
        await emitCreditsExhaustedOnce(params.userId);
      }
      throw e;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (/TrialCreditConsumption|does not exist/i.test(msg)) {
      console.error("[trial] TrialCreditConsumption missing — migration required");
      throw new TrialEntitlementError(
        "Demo kredi altyapısı henüz hazır değil.",
        503,
        "TRIAL_LEDGER_UNAVAILABLE"
      );
    }
    throw e;
  }
}

/** Wrap consume + analytics after successful /run */
export async function applyTrialCreditForFingerprint(params: {
  userId: string;
  calculationId: string;
  calculationType: string;
  inputFingerprint: string;
}): Promise<{ consumed: boolean; remaining: number }> {
  const result = await consumeTrialCreditForFingerprint(params);
  if (result.consumed) {
    trackEventAsync({
      type: AnalyticsEventType.TRIAL_CREDIT_CONSUMED,
      userId: params.userId,
      calculationId: params.calculationId,
      props: {
        calculationType: params.calculationType,
        inputFingerprint: params.inputFingerprint,
        remainingCredits: result.remaining,
      },
    });
    if (result.remaining <= 0) {
      await emitCreditsExhaustedOnce(params.userId);
    }
  }
  return result;
}

/**
 * @deprecated Save yolu kredi düşürmez. Eski imza — no-op bırakıldı.
 */
export async function applyTrialCreditAfterCompletion(_params: {
  userId: string;
  calculationId: string;
  calculationType: string;
}): Promise<void> {
  // Kaydet / COMPLETED geçişi kredi tüketmez; tüketim yalnız /calculations/run.
}

async function emitCreditsExhaustedOnce(userId: string): Promise<void> {
  try {
    const existing = await prisma.analyticsEvent.findFirst({
      where: { userId, type: AnalyticsEventType.TRIAL_CREDITS_EXHAUSTED },
      select: { id: true },
    });
    if (existing) return;
    trackEventAsync({
      type: AnalyticsEventType.TRIAL_CREDITS_EXHAUSTED,
      userId,
      props: {},
    });
  } catch {
    // ignore
  }
}

async function emitTrialExpiredOnce(userId: string): Promise<void> {
  try {
    const existing = await prisma.analyticsEvent.findFirst({
      where: { userId, type: AnalyticsEventType.TRIAL_EXPIRED },
      select: { id: true },
    });
    if (existing) return;
    trackEventAsync({
      type: AnalyticsEventType.TRIAL_EXPIRED,
      userId,
      props: {},
    });
  } catch {
    // ignore
  }
}

/**
 * @deprecated Save yolu kredi düşürmez / engellemez.
 * Kredi kapısı yalnız /calculations/run + inputFingerprint.
 */
export async function assertTrialMayCompleteNew(
  _userId: string,
  _calculationId?: string
): Promise<void> {
  // no-op
}
