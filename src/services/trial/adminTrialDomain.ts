/**
 * Admin demo uzatma / profesyonele çevirme — saf domain kuralları (DB yok).
 */

export type TrialEndReason =
  | "ACTIVE"
  | "EXPIRED"
  | "CREDITS_EXHAUSTED"
  | "EXPIRED_AND_CREDITS_EXHAUSTED";

export function resolveTrialEndReason(params: {
  isTrial: boolean;
  expiresAt: Date | null;
  creditBalance: number;
  now?: Date;
}): TrialEndReason | null {
  if (!params.isTrial) return null;
  const now = params.now ?? new Date();
  const timeOk = params.expiresAt != null && params.expiresAt.getTime() > now.getTime();
  // Demo kredi sınırı kaldırıldı: yalnızca süre belirleyici.
  const creditsOk = true;
  if (timeOk && creditsOk) return "ACTIVE";
  if (!timeOk && !creditsOk) return "EXPIRED_AND_CREDITS_EXHAUSTED";
  if (!timeOk) return "EXPIRED";
  return "CREDITS_EXHAUSTED";
}

export function trialEndReasonLabel(reason: TrialEndReason | null): string | null {
  switch (reason) {
    case "ACTIVE":
      return null;
    case "EXPIRED":
      return "Demo süresi sona erdi.";
    case "CREDITS_EXHAUSTED":
      return "Demo kredileri tükendi.";
    case "EXPIRED_AND_CREDITS_EXHAUSTED":
      return "Demo süresi ve kredileri sona erdi.";
    default:
      return null;
  }
}

/**
 * Aktif demo: mevcut expiresAt + gün
 * Süresi geçmiş: NOW + gün
 */
export function computeExtendedExpiresAt(
  currentExpiresAt: Date,
  addedDays: number,
  now: Date = new Date()
): Date {
  const days = Math.max(0, Math.floor(addedDays));
  const base =
    currentExpiresAt.getTime() > now.getTime() ? new Date(currentExpiresAt.getTime()) : new Date(now.getTime());
  base.setUTCDate(base.getUTCDate() + days);
  return base;
}

export function validateTrialExtendInput(addedDays: number, addedCredits: number): string | null {
  if (!Number.isFinite(addedDays) || addedDays < 0 || !Number.isInteger(addedDays)) {
    return "Ek süre 0 veya pozitif tam sayı olmalı.";
  }
  if (!Number.isFinite(addedCredits) || addedCredits < 0 || !Number.isInteger(addedCredits)) {
    return "Ek kredi 0 veya pozitif tam sayı olmalı.";
  }
  if (addedDays === 0 && addedCredits === 0) {
    return "Ek süre ve ek kredi aynı anda 0 olamaz.";
  }
  return null;
}

/** YYYY-MM-DD → Date UTC noon */
export function parseAdminDateOnly(isoDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) {
    throw new Error("INVALID_DATE");
  }
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
}

export function addMonthsUtc(start: Date, months: number): Date {
  const year = start.getUTCFullYear();
  const monthIndex = start.getUTCMonth();
  const day = start.getUTCDate();
  const target = new Date(Date.UTC(year, monthIndex + months, 1, start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

export function computePaidExpiresAt(startsAt: Date, plan: "monthly" | "yearly"): Date {
  if (plan === "yearly") return addMonthsUtc(startsAt, 12);
  return addMonthsUtc(startsAt, 1);
}

export function todayUtcDateOnly(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
