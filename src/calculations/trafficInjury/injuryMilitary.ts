import type { TrafficInjuryDraft } from "../types.js";
import { resolveMilitaryPeriod } from "../trafficDeath/supportPeriods/parseContext.js";
import { addDaysIso, addYearsToIso } from "./dateUtils.js";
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

/**
 * "18 yaşından başlat" seçiliyse ve yaralanan kaza tarihinde 18 yaşından küçükse:
 * kaza tarihinden 18. doğum gününün bir gün öncesine kadar sürekli iş göremezlik hesabı yapılmaz.
 */
export function resolveInjuryPre18Range(draft: TrafficInjuryDraft): { startDate: string; endDate: string; age18Date: string } | null {
  if (draft.disability?.startAt18 !== true) return null;
  const eventDate = draft.common.eventDate?.trim() ?? "";
  const birth = draft.parties.plaintiff.birthDate?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const age18 = addYearsToIso(birth, 18);
  if (!age18 || age18 <= eventDate) return null;
  return { startDate: eventDate, endDate: addDaysIso(age18, -1), age18Date: age18 };
}

/** "18 yaş altı çocuk için geçici iş göremezlik hesaplanmasın" seçili ve yaralanan kaza tarihinde 18 yaşından küçük mü? */
export function isTemporaryIncapacitySkippedUnder18(draft: TrafficInjuryDraft): boolean {
  if (draft.temporaryIncapacitySkipUnder18 !== true) return false;
  const eventDate = draft.common.eventDate?.trim() ?? "";
  const birth = draft.parties.plaintiff.birthDate?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return false;
  const age18 = addYearsToIso(birth, 18);
  return age18 != null && age18 > eventDate;
}

/** 18 yaş altı seçiminde rapor günleri "boş bırak": hiç hesaplanmaz (ne geçici ne sürekli). */
export function isTemporaryIncapacityBlankUnder18(draft: TrafficInjuryDraft): boolean {
  return draft.temporaryIncapacityUnder18Blank === true && isTemporaryIncapacitySkippedUnder18(draft);
}

/** Yaralanan kişi kazadan sonra vefat ettiyse (ve tarih kaza tarihinden sonraysa) vefat tarihi; yoksa null. */
export function resolveInjuredDeathDate(draft: TrafficInjuryDraft): string | null {
  const p = draft.parties.plaintiff;
  if (p.diedAfterAccident !== true) return null;
  const d = p.deathDate?.trim() ?? "";
  const ev = draft.common.eventDate?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}-\d{2}$/.test(ev) || d < ev) return null;
  return d;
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
