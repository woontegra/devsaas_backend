import { getNetMinWageForDate, NET_MIN_WAGE_PERIODS } from "../../data/netMinWage.js";
import { convertTlAmount, resolveForeignCurrency } from "../foreignCurrency.js";
import { futureIncomeRefDate } from "../incomeCore.js";
import { buildFuturePeriods } from "../trafficInjury/buildFuturePeriods.js";
import { actuarialDays360Inclusive } from "../trafficInjury/dayCount360.js";
import { discountRawForKn, increaseRateFor, knRawForPeriod } from "../trafficInjury/knFormat.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import type { TrafficDeathDraft } from "../types.js";
import { isDeceasedUnder18AtEvent, isRearingDeductionSkipped } from "./supportPeriods/parseContext.js";
import { addYearsToIso } from "../trafficInjury/dateUtils.js";
import type {
  TrafficDeathEducationExpenseFuturePeriod,
  TrafficDeathEducationExpenseParent,
  TrafficDeathEducationExpensePastPeriod,
  TrafficDeathEducationExpenseResult,
} from "./types.js";

/** Yetiştirme gideri pay oranı — sabit %5. */
export const EDUCATION_REARING_SHARE_RATE = 0.05;

export type EducationExpenseCalcStatus =
  | "READY"
  | "NO_END_DATE"
  | "INVALID_RANGE"
  | "NO_PARENTS"
  | "NO_MIN_WAGE";

function maxIso(a: string, b: string): string {
  return a >= b ? a : b;
}

function minIso(a: string, b: string): string {
  return a <= b ? a : b;
}

function findParent(
  draft: TrafficDeathDraft,
  relation: "father" | "mother"
): TrafficDeathEducationExpenseParent | null {
  const ben = draft.beneficiaries.find((b) => b.relation === relation);
  if (!ben) return null;
  const name = ben.fullName?.trim() || (relation === "father" ? "Baba" : "Anne");
  return { claimantId: ben.id, claimantName: name, relation };
}

function emptyResult(
  status: EducationExpenseCalcStatus,
  opts: {
    startDate: string | null;
    endDate: string | null;
    calculationDate: string | null;
    father: TrafficDeathEducationExpenseParent | null;
    mother: TrafficDeathEducationExpenseParent | null;
  }
): TrafficDeathEducationExpenseResult {
  return {
    status,
    startDate: opts.startDate,
    endDate: opts.endDate,
    calculationDate: opts.calculationDate,
    shareRate: EDUCATION_REARING_SHARE_RATE,
    father: opts.father,
    mother: opts.mother,
    pastPeriods: [],
    futurePeriods: [],
    futureBaseNetMinWage: null,
    fatherPastTotal: 0,
    fatherFutureTotal: 0,
    fatherTotal: 0,
    motherPastTotal: 0,
    motherFutureTotal: 0,
    motherTotal: 0,
    pastPeriodExpenseTotal: 0,
    futurePeriodExpenseTotal: 0,
    periodExpenseTotal: 0,
  };
}

/**
 * Kaza/hesap aralığını net asgari ücret dönemlerine böler.
 * Çalışma/gelir ücreti kullanılmaz.
 */
export function splitEducationExpenseWagePeriods(
  startDate: string,
  endDate: string
): Array<{ startDate: string; endDate: string; netMinWage: number }> {
  if (!startDate || !endDate || startDate > endDate) return [];
  const out: Array<{ startDate: string; endDate: string; netMinWage: number }> = [];
  for (const p of NET_MIN_WAGE_PERIODS) {
    const segStart = maxIso(startDate, p.startDate);
    const segEnd = minIso(endDate, p.endDate);
    if (segStart <= segEnd) {
      out.push({ startDate: segStart, endDate: segEnd, netMinWage: p.netAmount });
    }
  }
  return out;
}

function buildPastPeriods(
  startDate: string,
  pastEndDate: string,
  father: TrafficDeathEducationExpenseParent | null,
  mother: TrafficDeathEducationExpenseParent | null,
  /** Yabancı para birimiyle hesapta TL net asgari ücret bu kurla çevrilir (yoksa null). */
  fxRate: number | null = null
): TrafficDeathEducationExpensePastPeriod[] {
  const wageSegments = splitEducationExpenseWagePeriods(startDate, pastEndDate).map((s) => ({
    ...s,
    netMinWage: convertTlAmount(s.netMinWage, fxRate),
  }));
  return wageSegments.map((seg) => {
    const dayCount = actuarialDays360Inclusive(seg.startDate, seg.endDate);
    const dailyWage = dailyFromMonthly(seg.netMinWage);
    const periodExpense = roundMoney(dailyWage * dayCount);
    const rearingShare = roundMoney(periodExpense * EDUCATION_REARING_SHARE_RATE);
    return {
      startDate: seg.startDate,
      endDate: seg.endDate,
      netMinWage: seg.netMinWage,
      dailyWage,
      dayCount,
      periodExpense,
      shareRate: EDUCATION_REARING_SHARE_RATE,
      fatherRearingExpense: father ? rearingShare : 0,
      motherRearingExpense: mother ? rearingShare : 0,
    };
  });
}

/**
 * İşleyecek dönem: buildFuturePeriods + knRawForPeriod / discountRawForKn
 * (TRAFFIC_DEATH destek zararı ile aynı KN motoru).
 */
function buildFutureEducationPeriods(
  calculationDate: string,
  educationEndDate: string,
  baseNetMinWage: number,
  father: TrafficDeathEducationExpenseParent | null,
  mother: TrafficDeathEducationExpenseParent | null,
  increaseRate: number,
  /** O yılın asgari ücreti belliyse o yılın ücreti (yoksa hesap tarihindeki taban). */
  wageAt?: (date: string) => number | null
): TrafficDeathEducationExpenseFuturePeriod[] {
  const segments = buildFuturePeriods(calculationDate, educationEndDate, null);
  const out: TrafficDeathEducationExpenseFuturePeriod[] = [];

  for (const seg of segments) {
    const dayCount = actuarialDays360Inclusive(seg.startDate, seg.endDate);
    if (dayCount <= 0) continue;
    const segWage = wageAt?.(futureIncomeRefDate(calculationDate, seg.startDate)) ?? baseNetMinWage;
    const dailyWage = dailyFromMonthly(segWage);

    const knRaw = knRawForPeriod(seg.periodIndex, increaseRate);
    const discountRaw = discountRawForKn(knRaw);
    const increasedExpense = roundMoney(dailyWage * dayCount * knRaw);
    const discountedExpense = roundMoney(increasedExpense / knRaw);
    const rearingShare = roundMoney(discountedExpense * EDUCATION_REARING_SHARE_RATE);

    out.push({
      startDate: seg.startDate,
      endDate: seg.endDate,
      dayCount,
      netMinWage: segWage,
      dailyWage,
      kn: knRaw,
      discountFactor: discountRaw,
      increasedExpense,
      discountedExpense,
      shareRate: EDUCATION_REARING_SHARE_RATE,
      fatherRearingExpense: father ? rearingShare : 0,
      motherRearingExpense: mother ? rearingShare : 0,
      periodIndex: seg.periodIndex,
    });
  }

  return out;
}

export function calculateEducationExpenseDeduction(
  draft: TrafficDeathDraft
): TrafficDeathEducationExpenseResult | null {
  // Kullanıcı "yetiştirme gideri düşülmesin" seçtiyse (kaza tarihinde 18 yaş altı müteveffa) hesap üretilmez.
  if (isRearingDeductionSkipped(draft)) return null;
  // Okula gidiyorsa: öğrenimin bitirileceği tarihe kadar.
  // Öğrenim görmüyor / mezun ve kaza tarihinde 18 yaşından küçükse: 18 yaşını doldurduğu tarihe kadar (okul şartı aranmaz).
  // Diğer (özel bakıma muhtaç) ve 18 yaş üstü okula gitmeyen: yetiştirme gideri yok.
  const status = draft.deceasedFamilyInfo?.educationStatus ?? "";
  const inSchool = ["preschool", "primary", "middle", "high", "university", "postgraduate"].includes(status);
  const age18 = addYearsToIso(draft.deceased.birthDate?.trim() ?? "", 18) ?? "";
  const schoolEnd = inSchool ? draft.educationExpenseDeduction?.educationEndDate?.trim() || "" : "";
  // Seçimlik: okula giden ve öğrenimi 18 yaşından sonra bitecek çocukta yetiştirme gideri 18 yaşında bitsin.
  const schoolEndAt18 =
    inSchool && draft.educationExpenseDeduction?.rearingEndAt18 === true && age18 !== "" && schoolEnd !== "" && age18 < schoolEnd;
  const endIsAge18 =
    schoolEndAt18 || (!inSchool && (status === "not_in_education" || status === "graduate") && isDeceasedUnder18AtEvent(draft));
  const educationEndDate = endIsAge18 ? age18 : schoolEnd;
  // 18 yaş kazadan önce geçmişse düşülecek yetiştirme gideri yoktur.
  if (schoolEndAt18 && age18 <= (draft.common.eventDate?.trim() || "")) return null;
  const startDate = draft.common.eventDate?.trim() || "";
  const calculationDate = draft.common.calculationDate?.trim() || "";
  const fatherFound = findParent(draft, "father");
  const motherFound = findParent(draft, "mother");
  // Baba varsa her zaman dahil; anne yalnızca kullanıcı seçerse. Baba yoksa anne zorunlu olarak dahil.
  const father = fatherFound;
  const mother = fatherFound ? (draft.educationExpenseDeduction?.includeMother === true ? motherFound : null) : motherFound;

  if (!educationEndDate) {
    return emptyResult("NO_END_DATE", {
      startDate: startDate || null,
      endDate: null,
      calculationDate: calculationDate || null,
      father,
      mother,
    });
  }
  if (!startDate || !calculationDate || educationEndDate < startDate || startDate > calculationDate) {
    return emptyResult("INVALID_RANGE", {
      startDate: startDate || null,
      endDate: educationEndDate,
      calculationDate: calculationDate || null,
      father,
      mother,
    });
  }
  if (!father && !mother) {
    return emptyResult("NO_PARENTS", {
      startDate,
      endDate: educationEndDate,
      calculationDate,
      father: null,
      mother: null,
    });
  }

  // İşlemiş: kaza → min(hesap, öğrenim bitiş). Hesap sonrası gün işlemiş değildir.
  const pastEndDate = minIso(calculationDate, educationEndDate);
  const needsPast = startDate <= pastEndDate;
  const needsFuture = educationEndDate > calculationDate;

  if (needsPast && getNetMinWageForDate(startDate) == null) {
    return emptyResult("NO_MIN_WAGE", {
      startDate,
      endDate: educationEndDate,
      calculationDate,
      father,
      mother,
    });
  }

  let futureBaseNetMinWage: number | null = null;
  // Yabancı para birimiyle hesap: yetiştirme gideri Türk net asgari ücretiyle bulunur, kurla çevrilir.
  const fxRate = resolveForeignCurrency(draft)?.rate ?? null;
  if (needsFuture) {
    const tlBase = getNetMinWageForDate(calculationDate);
    futureBaseNetMinWage = tlBase == null ? null : convertTlAmount(tlBase, fxRate);
    if (futureBaseNetMinWage == null) {
      return emptyResult("NO_MIN_WAGE", {
        startDate,
        endDate: educationEndDate,
        calculationDate,
        father,
        mother,
      });
    }
  }

  const pastPeriods = needsPast
    ? buildPastPeriods(startDate, pastEndDate, father, mother, fxRate)
    : [];
  if (needsPast && pastPeriods.length === 0) {
    return emptyResult("NO_MIN_WAGE", {
      startDate,
      endDate: educationEndDate,
      calculationDate,
      father,
      mother,
    });
  }

  const futurePeriods =
    needsFuture && futureBaseNetMinWage != null
      ? buildFutureEducationPeriods(
          calculationDate,
          educationEndDate,
          futureBaseNetMinWage,
          father,
          mother,
          increaseRateFor(draft.calculationType),
          (d) => {
            const w = getNetMinWageForDate(d);
            return w == null ? null : convertTlAmount(w, fxRate);
          }
        )
      : [];

  if (pastPeriods.length === 0 && futurePeriods.length === 0) {
    return emptyResult("NO_MIN_WAGE", {
      startDate,
      endDate: educationEndDate,
      calculationDate,
      father,
      mother,
    });
  }

  const fatherPastTotal = roundMoney(pastPeriods.reduce((s, p) => s + p.fatherRearingExpense, 0));
  const motherPastTotal = roundMoney(pastPeriods.reduce((s, p) => s + p.motherRearingExpense, 0));
  const fatherFutureTotal = roundMoney(futurePeriods.reduce((s, p) => s + p.fatherRearingExpense, 0));
  const motherFutureTotal = roundMoney(futurePeriods.reduce((s, p) => s + p.motherRearingExpense, 0));
  const pastPeriodExpenseTotal = roundMoney(pastPeriods.reduce((s, p) => s + p.periodExpense, 0));
  const futurePeriodExpenseTotal = roundMoney(
    futurePeriods.reduce((s, p) => s + p.discountedExpense, 0)
  );

  return {
    status: "READY",
    startDate,
    endDate: educationEndDate,
    ...(endIsAge18 ? { endIsAge18: true } : {}),
    calculationDate,
    shareRate: EDUCATION_REARING_SHARE_RATE,
    father,
    mother,
    pastPeriods,
    futurePeriods,
    futureBaseNetMinWage,
    fatherPastTotal,
    fatherFutureTotal,
    fatherTotal: roundMoney(fatherPastTotal + fatherFutureTotal),
    motherPastTotal,
    motherFutureTotal,
    motherTotal: roundMoney(motherPastTotal + motherFutureTotal),
    pastPeriodExpenseTotal,
    futurePeriodExpenseTotal,
    periodExpenseTotal: roundMoney(pastPeriodExpenseTotal + futurePeriodExpenseTotal),
  };
}
