import { getNetMinWageForDate } from "../../data/netMinWage.js";
import type { TrafficDeathDraft } from "../types.js";
import { computeIncomeCoefficient, resolveIncomeMode } from "../validateAccidentIncome.js";
import { usesLegacyNonWorkingIncome } from "../trafficDeathIncomeUtils.js";
import { createIncomeRules, netMinWageExAgi, resolveAgiFamily, type IncomeBreakdown } from "../incomeCore.js";
import { AGI_LAST_DATE } from "../../data/agi.js";
import { foreignPeriodAmount, resolveForeignCurrency } from "../foreignCurrency.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import type { TrafficDeathResolvedIncome } from "./types.js";

export interface DeathResolvedIncome extends TrafficDeathResolvedIncome {
  getMonthlyNetForDate(date: string): number;
  /** Tarihteki gelirin bileşenleri (pasif dönem ve AGİ kuralları dahil). */
  breakdownForDate(date: string, phase?: "ACTIVE" | "PASSIVE"): IncomeBreakdown;
  /** Dönem bölme sınırları (pasif başlangıç, 01.05.2015 AGİ değişimi). */
  extraBoundaries(start: string, end: string): string[];
  calcDate: string;
}

/**
 * TRAFFIC_INJURY resolveIncome ile aynı katsayı / asgari ücret merdiveni.
 * Çalışmıyor ise nonWorkingSelectedIncome sabit gelir gibi işlenir.
 * Pasif dönemde gelir net asgari ücrettir; 31.12.2021 ve öncesinde AGİ kuralları uygulanır.
 */
export function resolveDeathIncome(
  draft: TrafficDeathDraft,
  warnings: string[],
  passiveStart: string | null = null
): DeathResolvedIncome {
  const eventDate = draft.common.eventDate || draft.deceased.deathDate;
  const calcDate = draft.common.calculationDate;

  const eventDateMinWage = eventDate ? getNetMinWageForDate(eventDate) : null;
  if (eventDate && eventDateMinWage == null) {
    warnings.push(`Olay tarihi (${eventDate}) için net asgari ücret dönemi bulunamadı.`);
  }

  let baseMonthlyAtEvent: number;
  let incomeMode: string;
  const legacyNonWorking = usesLegacyNonWorkingIncome(draft);

  if (legacyNonWorking) {
    incomeMode = "fixed";
    baseMonthlyAtEvent =
      typeof draft.nonWorkingSelectedIncome === "number" && Number.isFinite(draft.nonWorkingSelectedIncome)
        ? draft.nonWorkingSelectedIncome
        : 0;
  } else {
    incomeMode = resolveIncomeMode(draft.accidentIncome);
    if (incomeMode === "minWage") {
      baseMonthlyAtEvent = eventDateMinWage ?? 0;
    } else if (incomeMode === "fixed") {
      baseMonthlyAtEvent = draft.accidentIncome.fixedAmount ?? 0;
    } else if (incomeMode === "periods") {
      baseMonthlyAtEvent = eventDateMinWage ?? 0;
    } else if (incomeMode === "coefficient") {
      baseMonthlyAtEvent = roundMoney((eventDateMinWage ?? 0) * (computeIncomeCoefficient(draft.accidentIncome) ?? 0));
    } else {
      baseMonthlyAtEvent = draft.accidentIncome.averageNetResult ?? 0;
    }
  }

  // 31.12.2021 ve öncesi kaza: sabit / ortalama tutar AGİ hariç girilir, oran AGİ hariç asgari ücrete göre.
  const eventBase =
    !legacyNonWorking && eventDate && eventDate <= AGI_LAST_DATE ? netMinWageExAgi(eventDate) : eventDateMinWage;
  const coefficient =
    incomeMode === "coefficient" && !legacyNonWorking
      ? computeIncomeCoefficient(draft.accidentIncome) ?? 0
      : incomeMode === "periods"
        ? 1
        : eventBase != null && eventBase > 0
        ? baseMonthlyAtEvent / eventBase
        : 1;

  // Yabancı para birimiyle hesap: girilen sabit gelir ve pasif dönem tutarı hesap boyunca aynen kullanılır.
  const foreign = legacyNonWorking ? null : resolveForeignCurrency(draft);
  // Dönem dönem ücrette kaza tarihindeki tutar o dönemin tutarıdır.
  const foreignActive =
    foreign == null
      ? 0
      : incomeMode === "periods"
        ? foreignPeriodAmount(draft.accidentIncome?.wagePeriods, eventDate ?? "") ?? 0
        : draft.accidentIncome.fixedAmount ?? 0;
  if (foreign) baseMonthlyAtEvent = foreignActive;
  const rules = createIncomeRules({
    foreign: foreign ? { active: foreignActive, passive: foreign.passiveMonthly } : null,
    mode: legacyNonWorking ? "legacy" : incomeMode,
    coefficient: foreign ? 1 : coefficient,
    family: legacyNonWorking ? null : resolveAgiFamily(draft.accidentIncome?.agiFamily),
    passiveStart,
    fallbackMonthly: baseMonthlyAtEvent,
    warnings,
    coefficientBasis: legacyNonWorking ? undefined : draft.accidentIncome?.coefficientBasis,
    wagePeriods: !legacyNonWorking && incomeMode === "periods" ? draft.accidentIncome?.wagePeriods : undefined,
  });

  const monthlyNetAtEvent =
    foreign != null ||
    legacyNonWorking ||
    !eventDate ||
    eventDateMinWage == null ||
    ((incomeMode === "fixed" || incomeMode === "average") && eventDate > AGI_LAST_DATE)
      ? baseMonthlyAtEvent
      : rules.breakdown(eventDate, "ACTIVE").monthly;

  const getMonthlyNetForDate = (date: string): number => rules.breakdown(date).monthly;

  const monthlyNetAtCalculation = calcDate ? rules.breakdown(calcDate, "ACTIVE").monthly : monthlyNetAtEvent;

  return {
    incomeMode,
    monthlyNetAtEvent: roundMoney(monthlyNetAtEvent),
    monthlyNetAtCalculation: roundMoney(monthlyNetAtCalculation),
    dailyNetAtCalculation: dailyFromMonthly(monthlyNetAtCalculation),
    coefficient: foreign ? 1 : coefficient,
    eventDateMinWage,
    getMonthlyNetForDate,
    breakdownForDate: rules.breakdown,
    extraBoundaries: rules.boundaries,
    calcDate,
  };
}
