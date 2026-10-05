/**
 * Demo / trial domain sabitleri — TEK KAYNAK.
 * Frontend bu değerleri GET /demo/config veya /auth/me.trial alanından okur;
 * hardcode etmez.
 */

export const TRIAL_DURATION_DAYS = 7;
export const TRIAL_INITIAL_CREDITS = 10;

export function computeTrialExpiresAt(
  startsAt: Date = new Date(),
  durationDays: number = TRIAL_DURATION_DAYS
): Date {
  const days = Number.isFinite(durationDays) && durationDays > 0 ? Math.round(durationDays) : TRIAL_DURATION_DAYS;
  const end = new Date(startsAt.getTime());
  end.setUTCDate(end.getUTCDate() + days);
  return end;
}

export type TrialBlockReason = "TRIAL_EXPIRED" | "TRIAL_CREDITS_EXHAUSTED" | null;

export function trialDaysRemaining(expiresAt: Date, now: Date = new Date()): number {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
}
