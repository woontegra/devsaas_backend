import type { TrafficInjuryDraft } from "../types.js";
import { resolveMilitaryPeriod } from "../trafficDeath/supportPeriods/parseContext.js";
import { addDaysIso } from "./dateUtils.js";
import type { FuturePeriodSegment } from "./types.js";

/** Askerliğin sayılmaya başladığı tarih: geçici iş göremezlik varsa en son bitişi, yoksa kaza tarihi. */
export function injuryMilitaryBaseDate(draft: TrafficInjuryDraft): { date: string; fromTemporary: boolean } | null {
  const eventDate = draft.common.eventDate?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return null;
  let last = "";
  for (const p of draft.temporaryIncapacityPeriods ?? []) {
    const end = p.endDate?.trim() ?? "";
    if (p.startDate && /^\d{4}-\d{2}-\d{2}$/.test(end) && end > last) last = end;
  }
  return last > eventDate ? { date: last, fromTemporary: true } : { date: eventDate, fromTemporary: false };
}

/**
 * Yaralanmada askerlik dönemi (yalnız askerliğini yapmamış erkek):
 * kaza tarihi (geçici iş göremezlik varsa onun bitişi) + ara yıl → o tarihten itibaren ilk 1 Ocak başlar;
 * 12 ay: 1 Ocak – 31 Aralık, 6 ay: 1 Ocak – 30 Haziran. Bu dönemde sürekli iş göremezlik hesabı yapılmaz.
 */
export function resolveInjuryMilitaryRange(draft: TrafficInjuryDraft): { startDate: string; endDate: string } | null {
  const m = draft.military;
  if (!m || m.status !== "NOT_COMPLETED") return null;
  if (draft.parties.plaintiff.gender !== "MALE") return null;
  const base = injuryMilitaryBaseDate(draft);
  if (!base) return null;
  const p = resolveMilitaryPeriod(base.date, m.gapYears === 2 ? 2 : 1, m.durationMonths === 6 ? 6 : 12);
  return p ? { startDate: p.startDate, endDate: addDaysIso(p.endExclusive, -1) } : null;
}

/** İşleyecek dönem parçalarından askerlik dönemini çıkarır; diğer yılların KN sırası değişmez. */
export function excludeRangeFromFutureSegments(
  segments: FuturePeriodSegment[],
  range: { startDate: string; endDate: string } | null
): FuturePeriodSegment[] {
  if (!range) return segments;
  const out: FuturePeriodSegment[] = [];
  for (const seg of segments) {
    if (seg.endDate < range.startDate || seg.startDate > range.endDate) {
      out.push(seg);
      continue;
    }
    if (seg.startDate < range.startDate) out.push({ ...seg, endDate: addDaysIso(range.startDate, -1) });
    if (seg.endDate > range.endDate) out.push({ ...seg, startDate: addDaysIso(range.endDate, 1) });
  }
  return out;
}
