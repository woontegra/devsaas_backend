import { getNetMinWageForDate, NET_MIN_WAGE_PERIODS } from "../../data/netMinWage.js";
import { buildFuturePeriods } from "../trafficInjury/buildFuturePeriods.js";
import { actuarialDays360Inclusive } from "../trafficInjury/dayCount360.js";
import { discountRawForKn, increaseRateFor, knRawForPeriod } from "../trafficInjury/knFormat.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import type { TrafficDeathDraft } from "../types.js";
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
  mother: TrafficDeathEducationExpenseParent | null
): TrafficDeathEducationExpensePastPeriod[] {
  const wageSegments = splitEducationExpenseWagePeriods(startDate, pastEndDate);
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
  increaseRate: number
): TrafficDeathEducationExpenseFuturePeriod[] {
  const segments = buildFuturePeriods(calculationDate, educationEndDate, null);
  const dailyWage = dailyFromMonthly(baseNetMinWage);
  const out: TrafficDeathEducationExpenseFuturePeriod[] = [];

  for (const seg of segments) {
    const dayCount = actuarialDays360Inclusive(seg.startDate, seg.endDate);
    if (dayCount <= 0) continue;

    const knRaw = knRawForPeriod(seg.periodIndex, increaseRate);
    const discountRaw = discountRawForKn(knRaw);
    const increasedExpense = roundMoney(dailyWage * dayCount * knRaw);
    const discountedExpense = roundMoney(increasedExpense / knRaw);
    const rearingShare = roundMoney(discountedExpense * EDUCATION_REARING_SHARE_RATE);

    out.push({
      startDate: seg.startDate,
      endDate: seg.endDate,
      dayCount,
      netMinWage: baseNetMinWage,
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
  // Öğrenimi devam etmiyorsa (mezun / öğrenim görmüyor / diğer) eğitim gideri düşülmez.
  const inSchool = ["preschool", "primary", "middle", "high", "university", "postgraduate"].includes(draft.deceasedFamilyInfo?.educationStatus ?? "");
  const educationEndDate = inSchool ? draft.educationExpenseDeduction?.educationEndDate?.trim() || "" : "";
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
  if (needsFuture) {
    futureBaseNetMinWage = getNetMinWageForDate(calculationDate);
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
    ? buildPastPeriods(startDate, pastEndDate, father, mother)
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
          increaseRateFor(draft.calculationType)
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
