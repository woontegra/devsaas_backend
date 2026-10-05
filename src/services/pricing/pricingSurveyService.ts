/**
 * Fiyat anketi — test kullanıcıları; feature flag ile kapatılır.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import { getUserAccessProfile } from "../subscriptionAccessService.js";
import { getPricingSurveySetting } from "../settings/appSettingsService.js";
import { matchesAudience } from "./pricingSurveyAudience.js";

export type PurchaseIntent = "YES" | "MAYBE" | "NO";

export type PricingSurveyIneligibleReason =
  | "SURVEY_DISABLED"
  | "NO_COMPLETED_CALCULATION"
  | "ALREADY_RESPONDED"
  | "NOT_IN_AUDIENCE";

export type PricingSurveyStatus = {
  eligible: boolean;
  reason: PricingSurveyIneligibleReason | null;
  enabled: boolean;
  audience: string;
  alreadySubmitted: boolean;
  completedCalculationCount: number;
  submittedAt: string | null;
};

async function countSuccessfulCalculations(userId: string): Promise<number> {
  const completed = await prisma.savedCalculation.count({
    where: { userId, status: "COMPLETED" },
  });
  let trialRuns = 0;
  try {
    const rows = await prisma.$queryRaw<Array<{ c: number }>>`
      SELECT COUNT(*)::int AS c FROM "TrialCreditConsumption" WHERE "userId" = ${userId}
    `;
    trialRuns = Number(rows[0]?.c ?? 0);
  } catch {
    trialRuns = 0;
  }
  // Eligibility için en az bir başarılı parasal sonuç veya kaydedilmiş COMPLETED yeterli
  return Math.max(completed, trialRuns > 0 ? trialRuns : 0);
}

export async function getPricingSurveyStatusForUser(userId: string): Promise<PricingSurveyStatus> {
  const setting = await getPricingSurveySetting();
  const profile = await getUserAccessProfile(userId);
  const existing = await prisma.pricingSurveyResponse.findUnique({
    where: { userId },
    select: { id: true, submittedAt: true },
  });
  const completedCalculationCount = await countSuccessfulCalculations(userId);
  const audienceOk = matchesAudience(setting.audience, profile);

  let reason: PricingSurveyIneligibleReason | null = null;
  if (!setting.enabled) reason = "SURVEY_DISABLED";
  else if (existing) reason = "ALREADY_RESPONDED";
  else if (!audienceOk) reason = "NOT_IN_AUDIENCE";
  else if (completedCalculationCount < 1) reason = "NO_COMPLETED_CALCULATION";

  return {
    eligible: reason === null,
    reason,
    enabled: setting.enabled,
    audience: setting.audience,
    alreadySubmitted: Boolean(existing),
    completedCalculationCount,
    submittedAt: existing?.submittedAt.toISOString() ?? null,
  };
}

export async function markPricingSurveyShown(userId: string, sessionId?: string | null) {
  trackEventAsync({
    type: AnalyticsEventType.PRICING_SURVEY_SHOWN,
    userId,
    sessionId,
  });
}

export async function markPricingSurveyDismissed(userId: string, sessionId?: string | null) {
  trackEventAsync({
    type: AnalyticsEventType.PRICING_SURVEY_DISMISSED,
    userId,
    sessionId,
  });
}

function surveyError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const err = new Error(message) as Error & { status: number; code: string };
  err.status = status;
  err.code = code;
  return err;
}

export async function submitPricingSurvey(
  userId: string,
  input: {
    monthlyPriceSuggested: number;
    yearlyPriceSuggested: number;
    purchaseIntent: PurchaseIntent;
    comment?: string | null;
  },
  sessionId?: string | null
) {
  const status = await getPricingSurveyStatusForUser(userId);
  if (!status.enabled) {
    throw surveyError("Fiyat anketi kapalı.", 403, "SURVEY_DISABLED");
  }
  if (status.alreadySubmitted) {
    throw surveyError("Anket daha önce yanıtlandı.", 409, "SURVEY_ALREADY_SUBMITTED");
  }
  if (status.reason === "NOT_IN_AUDIENCE") {
    throw surveyError("Anket bu hesap için geçerli değil.", 403, "NOT_IN_AUDIENCE");
  }
  if (status.completedCalculationCount < 1) {
    throw surveyError(
      "Anket için en az bir tamamlanmış hesaplama gerekli.",
      400,
      "NO_COMPLETED_CALCULATION"
    );
  }

  const monthly = Math.floor(Number(input.monthlyPriceSuggested));
  const yearly = Math.floor(Number(input.yearlyPriceSuggested));
  if (!Number.isFinite(monthly) || monthly <= 0 || monthly > 10_000_000) {
    throw surveyError("Geçersiz aylık fiyat.", 400, "INVALID_MONTHLY");
  }
  if (!Number.isFinite(yearly) || yearly <= 0 || yearly > 100_000_000) {
    throw surveyError("Geçersiz yıllık fiyat.", 400, "INVALID_YEARLY");
  }
  const intent = input.purchaseIntent;
  if (intent !== "YES" && intent !== "MAYBE" && intent !== "NO") {
    throw surveyError("Geçersiz satın alma niyeti.", 400, "INVALID_INTENT");
  }

  try {
    const row = await prisma.pricingSurveyResponse.create({
      data: {
        userId,
        monthlyPriceSuggested: monthly,
        yearlyPriceSuggested: yearly,
        purchaseIntent: intent,
        comment: input.comment?.trim()?.slice(0, 2000) || null,
      },
    });

    trackEventAsync({
      type: AnalyticsEventType.PRICING_SURVEY_SUBMITTED,
      userId,
      sessionId,
      props: { purchaseIntent: intent },
    });

    return row;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw surveyError("Anket daha önce yanıtlandı.", 409, "SURVEY_ALREADY_SUBMITTED");
    }
    throw e;
  }
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 0) {
    return Math.round(((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2);
  }
  return s[mid] ?? null;
}

export async function getAdminPricingSurveySummary() {
  const setting = await getPricingSurveySetting();
  const [shown, responses] = await Promise.all([
    prisma.analyticsEvent.count({ where: { type: AnalyticsEventType.PRICING_SURVEY_SHOWN } }),
    prisma.pricingSurveyResponse.findMany({
      orderBy: { submittedAt: "desc" },
      include: {
        user: { select: { id: true, email: true, name: true } },
      },
    }),
  ]);

  const monthly = responses.map((r) => r.monthlyPriceSuggested);
  const yearly = responses.map((r) => r.yearlyPriceSuggested);
  const avg = (arr: number[]) =>
    arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;

  const intentDist = { YES: 0, MAYBE: 0, NO: 0 };
  for (const r of responses) {
    if (r.purchaseIntent === "YES" || r.purchaseIntent === "MAYBE" || r.purchaseIntent === "NO") {
      intentDist[r.purchaseIntent] += 1;
    }
  }

  return {
    setting,
    shown,
    answered: responses.length,
    responseRate: shown > 0 ? Math.round((responses.length / shown) * 1000) / 10 : null,
    monthly: {
      average: avg(monthly),
      median: median(monthly),
      min: monthly.length ? Math.min(...monthly) : null,
      max: monthly.length ? Math.max(...monthly) : null,
    },
    yearly: {
      average: avg(yearly),
      median: median(yearly),
      min: yearly.length ? Math.min(...yearly) : null,
      max: yearly.length ? Math.max(...yearly) : null,
    },
    purchaseIntent: intentDist,
    items: responses.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      monthlyPriceSuggested: r.monthlyPriceSuggested,
      yearlyPriceSuggested: r.yearlyPriceSuggested,
      purchaseIntent: r.purchaseIntent,
      comment: r.comment,
      submittedAt: r.submittedAt.toISOString(),
    })),
  };
}

/** Saf helpers — unit test */
export function resolvePricingSurveyReason(params: {
  enabled: boolean;
  alreadySubmitted: boolean;
  audienceOk: boolean;
  completedCalculationCount: number;
}): PricingSurveyIneligibleReason | null {
  if (!params.enabled) return "SURVEY_DISABLED";
  if (params.alreadySubmitted) return "ALREADY_RESPONDED";
  if (!params.audienceOk) return "NOT_IN_AUDIENCE";
  if (params.completedCalculationCount < 1) return "NO_COMPLETED_CALCULATION";
  return null;
}

export function validateSurveyPrices(monthly: unknown, yearly: unknown): {
  ok: boolean;
  monthly?: number;
  yearly?: number;
  code?: string;
} {
  const m = Math.floor(Number(monthly));
  const y = Math.floor(Number(yearly));
  if (!Number.isFinite(m) || m <= 0 || m > 10_000_000) {
    return { ok: false, code: "INVALID_MONTHLY" };
  }
  if (!Number.isFinite(y) || y <= 0 || y > 100_000_000) {
    return { ok: false, code: "INVALID_YEARLY" };
  }
  return { ok: true, monthly: m, yearly: y };
}
