import type { TrafficInjuryDraft } from "../types.js";
import type { DateRange } from "./dateUtils.js";
import { maxIso, minIso } from "./dateUtils.js";
import { resolveInjuredDeathDate } from "./injuryMilitary.js";
import { getNetMinWageForDate } from "../../data/netMinWage.js";

/**
 * Seçimlik "işlemiş dönemi yıl sonuna kadar uzat": hesap tarihinin yılının 31.12'si.
 * İşlemiş dönem bitişi elle girildiyse ya da o yılın yıl sonu asgari ücreti tabloda yoksa uygulanmaz (null).
 */
export function resolveProcessedYearEnd(
  common: { calculationDate?: string; extendProcessedToYearEnd?: boolean } | undefined,
  manualProcessedEnd?: string | null
): string | null {
  if (common?.extendProcessedToYearEnd !== true) return null;
  if (manualProcessedEnd && manualProcessedEnd.trim()) return null;
  const c = common.calculationDate?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c)) return null;
  const yearEnd = `${c.slice(0, 4)}-12-31`;
  if (yearEnd <= c) return null;
  if (getNetMinWageForDate(yearEnd) == null) return null;
  return yearEnd;
}

export interface ProcessedWindow {
  startDate: string;
  endDate: string;
}

/** İşlemiş dönem penceresi — kullanıcı tarihleri veya varsayılan kaza/hesap tarihi */
export function buildProcessedWindow(draft: TrafficInjuryDraft): ProcessedWindow {
  const startDate = draft.processedPeriodStartDate ?? draft.common.eventDate;
  const rawEnd = draft.processedPeriodEndDate ?? draft.common.calculationDate;
  // Yaralanan vefat ettiyse işlemiş dönem vefat tarihini geçmez.
  const death = resolveInjuredDeathDate(draft);
  const endDate = death && death < rawEnd ? death : rawEnd;
  return {
    startDate: minIso(startDate, endDate),
    endDate: maxIso(startDate, endDate),
  };
}

/** Maluliyet sonrası işlemiş dönem aralığı */
export function buildPermanentProcessedRange(
  draft: TrafficInjuryDraft,
  window: ProcessedWindow
): DateRange | null {
  const disabilityStart = draft.disability.disabilityStartDate;
  if (!disabilityStart) return null;

  const startDate = maxIso(disabilityStart, window.startDate);
  const endDate = window.endDate;
  if (startDate > endDate) return null;
  return { startDate, endDate };
}
