import type { TrafficInjuryDraft } from "../types.js";
import { actuarialDays360Inclusive } from "./dayCount360.js";
import {
  intersectRanges,
  minWageBoundaryDates,
  splitRangeByBoundaries,
  subtractRanges,
  type DateRange,
} from "./dateUtils.js";
import { dailyFromMonthly, roundMoney } from "./money.js";
import { incomeDetailOf } from "../incomeCore.js";
import type { ResolvedIncome } from "./resolveIncome.js";
import type { TrafficInjuryPeriodRow } from "./types.js";
import type { ProcessedWindow } from "./buildProcessedPeriods.js";
import { buildPermanentProcessedRange } from "./buildProcessedPeriods.js";
import { resolveInjuryMilitaryRange } from "./injuryMilitary.js";

function tempExclusionRanges(draft: TrafficInjuryDraft, window: ProcessedWindow): DateRange[] {
  return draft.temporaryIncapacityPeriods
    .filter((p) => p.startDate && p.endDate)
    .map((p) => intersectRanges({ startDate: p.startDate, endDate: p.endDate }, window))
    .filter((r): r is DateRange => r != null);
}

export function calculateProcessedPermanent(
  draft: TrafficInjuryDraft,
  window: ProcessedWindow,
  income: ResolvedIncome
): { rows: TrafficInjuryPeriodRow[]; total: number } {
  const permanentRange = buildPermanentProcessedRange(draft, window);
  if (!permanentRange) return { rows: [], total: 0 };

  const disabilityRate = draft.disability.permanentDisabilityRate ?? 0;
  const military = resolveInjuryMilitaryRange(draft);
  const militaryInWindow = military ? intersectRanges(military, window) : null;
  const exclusions = [...tempExclusionRanges(draft, window), ...(militaryInWindow ? [militaryInWindow] : [])];
  const segments = subtractRanges(permanentRange, exclusions);

  const rows: TrafficInjuryPeriodRow[] = [];

  for (const seg of segments) {
    const cuts = [...minWageBoundaryDates(seg.startDate, seg.endDate), ...income.extraBoundaries(seg.startDate, seg.endDate)];
    for (const wageSeg of splitRangeByBoundaries(seg, cuts)) {
      const dayCount = actuarialDays360Inclusive(wageSeg.startDate, wageSeg.endDate);
      if (dayCount <= 0) continue;

      const inc = income.breakdownForDate(wageSeg.startDate);
      const monthlyNetIncome = inc.monthly;
      const dailyNetIncome = dailyFromMonthly(monthlyNetIncome);
      const grossLoss = roundMoney(dailyNetIncome * dayCount);
      const periodDamage = roundMoney(grossLoss * (disabilityRate / 100));

      rows.push({
        startDate: wageSeg.startDate,
        endDate: wageSeg.endDate,
        dayCount,
        monthlyNetIncome,
        dailyNetIncome,
        disabilityRate,
        periodDamage,
        periodKind: "processed_permanent",
        ...(inc.passive ? { phase: "PASSIVE" as const } : {}),
        incomeDetail: incomeDetailOf(inc),
      });
    }
  }

  const total = roundMoney(rows.reduce((s, r) => s + r.periodDamage, 0));
  return { rows, total };
}
