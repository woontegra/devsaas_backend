import { isPaidUnlimitedPlan } from "../trial/trialEntitlementService.js";
import {
  addMonthsUtc,
  computePaidExpiresAt,
  parseAdminDateOnly,
  todayUtcDateOnly,
} from "../trial/adminTrialDomain.js";

export type SaasPlan = "monthly" | "yearly";
export type SaasProvisionResultCode = "CREATED" | "CONVERTED" | "RENEWED";

export type ExistingSubscription = {
  id: string;
  plan: string;
  isTrial: boolean;
  startsAt: Date;
  expiresAt: Date;
};

export type SaasWindowDecision = {
  result: SaasProvisionResultCode;
  startsAt: Date;
  expiresAt: Date;
  zeroTrialCredits: boolean;
  subscriptionId: string | null;
};

export function paidWindowFromToday(plan: SaasPlan, now: Date): { startsAt: Date; expiresAt: Date } {
  const startsAt = parseAdminDateOnly(todayUtcDateOnly(now));
  return { startsAt, expiresAt: computePaidExpiresAt(startsAt, plan) };
}

function isActivePaidSubscription(sub: ExistingSubscription, now: Date): boolean {
  return (
    !sub.isTrial &&
    isPaidUnlimitedPlan(sub.plan, false) &&
    sub.expiresAt.getTime() > now.getTime()
  );
}

/**
 * Aktif ücretli abonelik mevcut bitişten uzar.
 * Demo, süresi dolmuş abonelik ve ücretli olmayan plan bugünden yeni pencere açar.
 */
export function decideSaasWindow(
  plan: SaasPlan,
  subscription: ExistingSubscription | null,
  now: Date
): SaasWindowDecision {
  if (!subscription) {
    const window = paidWindowFromToday(plan, now);
    return {
      result: "CREATED",
      startsAt: window.startsAt,
      expiresAt: window.expiresAt,
      zeroTrialCredits: false,
      subscriptionId: null,
    };
  }

  if (subscription.isTrial) {
    const window = paidWindowFromToday(plan, now);
    return {
      result: "CONVERTED",
      startsAt: window.startsAt,
      expiresAt: window.expiresAt,
      zeroTrialCredits: true,
      subscriptionId: subscription.id,
    };
  }

  if (isActivePaidSubscription(subscription, now)) {
    const months = plan === "yearly" ? 12 : 1;
    return {
      result: "RENEWED",
      startsAt: subscription.startsAt,
      expiresAt: addMonthsUtc(subscription.expiresAt, months),
      zeroTrialCredits: false,
      subscriptionId: subscription.id,
    };
  }

  const window = paidWindowFromToday(plan, now);
  return {
    result: "RENEWED",
    startsAt: window.startsAt,
    expiresAt: window.expiresAt,
    zeroTrialCredits: false,
    subscriptionId: subscription.id,
  };
}
