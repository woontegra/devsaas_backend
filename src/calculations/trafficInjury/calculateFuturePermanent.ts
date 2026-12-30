import { actuarialDays360Inclusive } from "./dayCount360.js";
import { discountRawForKn, knRawForPeriod } from "./knFormat.js";
import { dailyFromMonthly, roundMoney } from "./money.js";
import { futureIncomeRefDate, incomeDetailOf } from "../incomeCore.js";
import type { ResolvedIncome } from "./resolveIncome.js";
import type { FuturePeriodSegment, TrafficInjuryPeriodRow } from "./types.js";

export function calculateFuturePermanent(
  segments: FuturePeriodSegment[],
  income: ResolvedIncome,
  disabilityRate: number,
  increaseRate?: number
): { rows: TrafficInjuryPeriodRow[]; total: number } {
  const rows: TrafficInjuryPeriodRow[] = [];

  for (const seg of segments) {
    // Gelir, o yılın asgari ücreti belliyse o yılın ücretiyle, değilse son bilinen asgari ücretle bulunur
    // (pasif dönemde net asgari ücret).
    const inc = income.breakdownForDate(futureIncomeRefDate(income.calcDate, seg.startDate), seg.phase === "PASSIVE" ? "PASSIVE" : "ACTIVE");
    const monthlyNetIncome = inc.monthly;
    const dailyNetIncome = dailyFromMonthly(monthlyNetIncome);
    const dayCount = actuarialDays360Inclusive(seg.startDate, seg.endDate);
    if (dayCount <= 0) continue;

    const knRaw = knRawForPeriod(seg.periodIndex, increaseRate);
    const discountRaw = discountRawForKn(knRaw);
    const increasedIncome = roundMoney(dailyNetIncome * dayCount * knRaw);
    const discountedIncome = roundMoney(increasedIncome / knRaw);
    const periodDamage = roundMoney(discountedIncome * (disabilityRate / 100));

    rows.push({
      startDate: seg.startDate,
      endDate: seg.endDate,
      dayCount,
      monthlyNetIncome,
      dailyNetIncome,
      kn: knRaw,
      discountFactor: discountRaw,
      increasedIncome,
      discountedIncome,
      disabilityRate,
      periodDamage,
      periodKind: "future_permanent",
      phase: seg.phase,
      incomeDetail: incomeDetailOf(inc),
    });
  }

  const total = roundMoney(rows.reduce((s, r) => s + r.periodDamage, 0));
  return { rows, total };
}
