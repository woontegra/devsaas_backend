import type { AccidentIncomeBlock, TrafficDeathDraft } from "./types.js";
import { getNetMinWageForDate } from "../data/netMinWage.js";
import { computeIncomeCoefficient, resolveIncomeMode } from "./validateAccidentIncome.js";

/**
 * Eski kayıt: "Çalışmıyor" + "Esas alınacak gelir" (nonWorkingSelectedIncome) girilmiş.
 * Yeni ekranda çalışma durumu ne olursa olsun gelir, yaralanmadaki gelir bölümüyle
 * (asgari / sabit / ortalama / katsayı) girilir; nonWorkingSelectedIncome boş gelir.
 */
export function usesLegacyNonWorkingIncome(draft: TrafficDeathDraft): boolean {
  const v = draft.nonWorkingSelectedIncome;
  return draft.employmentStatus === "NOT_WORKING" && typeof v === "number" && Number.isFinite(v) && v > 0;
}

export function resolveTrafficDeathEffectiveNetIncome(draft: TrafficDeathDraft): number | null {
  const eventDate = draft.common?.eventDate;
  if (usesLegacyNonWorkingIncome(draft)) return draft.nonWorkingSelectedIncome as number;
  if (draft.employmentStatus !== "WORKING" && draft.employmentStatus !== "NOT_WORKING") return null;
  return resolveWorkingAccidentIncomeAmount(draft.accidentIncome, eventDate);
}

export function resolveWorkingAccidentIncomeAmount(
  income: AccidentIncomeBlock | undefined,
  eventDate: string | undefined
): number | null {
  const mode = resolveIncomeMode(income);
  if (mode === "minWage") {
    if (!eventDate) return null;
    return getNetMinWageForDate(eventDate);
  }
  if (mode === "coefficient") {
    if (!eventDate) return null;
    const minWage = getNetMinWageForDate(eventDate);
    const c = computeIncomeCoefficient(income);
    return minWage != null && c != null ? Math.round(minWage * c * 100) / 100 : null;
  }
  if (mode === "fixed") {
    const v = income?.fixedAmount;
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
  }
  const avg = income?.averageNetResult;
  return typeof avg === "number" && Number.isFinite(avg) && avg > 0 ? avg : null;
}

export function isTrafficDeathIncomeSectionComplete(draft: TrafficDeathDraft): boolean {
  if (draft.employmentStatus !== "WORKING" && draft.employmentStatus !== "NOT_WORKING") {
    return false;
  }
  return resolveTrafficDeathEffectiveNetIncome(draft) != null;
}
