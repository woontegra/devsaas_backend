/**
 * Abonelik plan sabitleri — Faz 3 ticari model.
 * Legacy plan string'leri okunur; kör dönüşüm yapılmaz.
 */

/** Satışa açık / admin seçilebilir yeni planlar */
export const CANONICAL_PLANS = ["credit", "monthly", "yearly"] as const;
export type CanonicalPlan = (typeof CANONICAL_PLANS)[number];

/** Eski DB değerleri — koru, UI'da etiketle */
export const LEGACY_PLANS = ["starter", "single", "free", "pro", "admin"] as const;

export const PAID_SUBSCRIPTION_PLANS = new Set([
  "monthly",
  "yearly",
  "pro", // legacy
  "admin", // legacy plan string — role değil
]);

/** Kalıcı kayıt açan planlar (kredi tüketimi henüz yok; credit balance altyapısı ayrı) */
export const SAVE_ENABLED_PLANS = new Set([
  "monthly",
  "yearly",
  "pro",
  "admin",
  // credit: ileride balance>0 ile açılacak; şimdilik abonelik süresi varsa da kayda izin verme (tüketim bağlanmadı)
]);

export const SINGLE_ACCOUNT_PLANS = new Set(["starter", "single", "free"]);

export function isCanonicalPlan(plan: string | null | undefined): plan is CanonicalPlan {
  return plan === "credit" || plan === "monthly" || plan === "yearly";
}

export function normalizeAdminPlanInput(plan: string | null | undefined): string {
  const p = (plan ?? "monthly").trim().toLowerCase();
  if (p === "credit" || p === "monthly" || p === "yearly") return p;
  // Legacy admin UI değerlerini kabul et (eski kayıt düzenleme)
  if (LEGACY_PLANS.includes(p as (typeof LEGACY_PLANS)[number])) return p;
  return "monthly";
}
