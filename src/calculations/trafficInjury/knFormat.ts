/** KN / iskonto çarpanı — tam hassasiyet hesap, 8 ondalık gösterim (referans cetvel) */

export const WAGE_INCREASE_RATE = 1.1;

/** SGK rücu yaralanma: %5 artış / %5 iskonto. */
export const SGK_RECOURSE_INCREASE_RATE = 1.05;

/** Hesap türüne göre artış/iskonto oranı (SGK rücu %5, diğerleri %10). */
export function increaseRateFor(calculationType: string | undefined): number {
  return calculationType === "SGK_RECOURSE_INJURY" || calculationType === "SGK_RECOURSE_DEATH" ? SGK_RECOURSE_INCREASE_RATE : WAGE_INCREASE_RATE;
}

export function knRawForPeriod(periodIndex: number, rate: number = WAGE_INCREASE_RATE): number {
  return Math.pow(rate, periodIndex);
}

export function discountRawForKn(knRaw: number): number {
  return 1 / knRaw;
}

/** Gösterim: 8 ondalık, kesme (yuvarlama değil) */
export function truncateToDecimals(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.trunc(value * factor) / factor;
}

export function formatKn8Display(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const t = truncateToDecimals(value, 8);
  return t.toLocaleString("tr-TR", { minimumFractionDigits: 8, maximumFractionDigits: 8 });
}
