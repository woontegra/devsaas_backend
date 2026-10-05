import type { PricingSurveyAudience } from "../settings/appSettingsService.js";
import { PAID_SUBSCRIPTION_PLANS } from "../subscriptionPlans.js";

/** Exported for unit tests — mirrors pricingSurveyService audience gate */
export function matchesAudience(
  audience: PricingSurveyAudience,
  profile: { isTrial: boolean; plan: string | null; isAdmin: boolean; role: string }
): boolean {
  if (profile.isAdmin || profile.role === "ADMIN") return false;
  if (audience === "ALL") return true;
  if (audience === "TRIAL") return profile.isTrial === true;
  if (profile.isTrial) return true;
  if (!profile.plan) return true;
  return !PAID_SUBSCRIPTION_PLANS.has(profile.plan);
}
