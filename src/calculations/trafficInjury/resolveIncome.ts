import { getNetMinWageForDate } from "../../data/netMinWage.js";
import type { TrafficInjuryDraft } from "../types.js";
import { computeIncomeCoefficient } from "../validateAccidentIncome.js";
import { createIncomeRules, netMinWageExAgi, resolveAgiFamily, type IncomeBreakdown } from "../incomeCore.js";
import { AGI_LAST_DATE } from "../../data/agi.js";
import { foreignPeriodAmount, resolveForeignCurrency } from "../foreignCurrency.js";
import { dailyFromMonthly, roundMoney } from "./money.js";
import type { ResolvedIncomeInfo } from "./types.js";

export interface ResolvedIncome extends ResolvedIncomeInfo {
  getMonthlyNetForDate(date: string): number;
  /** Tarihteki gelirin bileşenleri (pasif dönem ve AGİ kuralları dahil). */
  breakdownForDate(date: string, phase?: "ACTIVE" | "PASSIVE"): IncomeBreakdown;
  /** Dönem bölme sınırları (pasif başlangıç, 01.05.2015 AGİ değişimi). */
  extraBoundaries(start: string, end: string): string[];
  /** Hesap tarihi sonrası pasif dönemlerde kullanılan aylık gelir. */
  passiveMonthlyAtCalculation: number;
  /** Hesap tarihi */
  calcDate: string;
}

export function resolveIncome(
  draft: TrafficInjuryDraft,
  warnings: string[],
  passiveStart: string | null = null
): ResolvedIncome {
  const eventDate = draft.common.eventDate;
  const calcDate = draft.common.calculationDate;
  const { incomeMode, fixedAmount, averageNetResult } = draft.accidentIncome;

  const eventDateMinWage = getNetMinWageForDate(eventDate);
  if (eventDateMinWage == null) {
    warnings.push(`Kaza tarihi (${eventDate}) için net asgari ücret dönemi bulunamadı.`);
  }

  let baseMonthlyAtEvent: number;
  let coefficient: number;
  if (incomeMode === "periods") {
    // Dönem dönem ücret: gelir her tarih için girilen dönemlerden bulunur (kurallarda).
    coefficient = 1;
    baseMonthlyAtEvent = eventDateMinWage ?? 0;
  } else if (incomeMode === "coefficient") {
    // Katsayı modu: kullanıcının bilinen ücret / asgari ücret ile bulduğu katsayı
    // kaza tarihindeki (ve sonraki dönemlerin) net asgari ücretine uygulanır.
    coefficient = computeIncomeCoefficient(draft.accidentIncome) ?? 0;
    baseMonthlyAtEvent = roundMoney((eventDateMinWage ?? 0) * coefficient);
  } else {
    if (incomeMode === "minWage") {
      baseMonthlyAtEvent = eventDateMinWage ?? 0;
    } else if (incomeMode === "fixed") {
      baseMonthlyAtEvent = fixedAmount ?? 0;
    } else {
      baseMonthlyAtEvent = averageNetResult ?? 0;
    }
    // 31.12.2021 ve öncesi kaza: tutar AGİ hariç girilir, oran AGİ hariç asgari ücrete göre bulunur.
    const eventBase = eventDate <= AGI_LAST_DATE ? netMinWageExAgi(eventDate) : eventDateMinWage;
    coefficient = eventBase != null && eventBase > 0 ? baseMonthlyAtEvent / eventBase : 1;
  }

  // Yabancı para birimiyle hesap: girilen sabit gelir ve pasif dönem tutarı hesap boyunca aynen kullanılır.
  const foreign = resolveForeignCurrency(draft);
  // Dönem dönem ücrette kaza tarihindeki tutar o dönemin tutarıdır.
  const foreignActive =
    foreign == null
      ? 0
      : incomeMode === "periods"
        ? foreignPeriodAmount(draft.accidentIncome.wagePeriods, eventDate) ?? 0
        : fixedAmount ?? 0;
  if (foreign) {
    baseMonthlyAtEvent = foreignActive;
    coefficient = 1;
  }
  const rules = createIncomeRules({
    foreign: foreign ? { active: foreignActive, passive: foreign.passiveMonthly } : null,
    mode: incomeMode,
    coefficient,
    family: resolveAgiFamily(draft.accidentIncome.agiFamily),
    passiveStart,
    fallbackMonthly: baseMonthlyAtEvent,
    warnings,
    coefficientBasis: draft.accidentIncome.coefficientBasis,
    wagePeriods: incomeMode === "periods" ? draft.accidentIncome.wagePeriods : undefined,
  });

  // Sabit ve ortalama gelirde kaza tarihindeki gelir kullanıcının girdiği tutardır.
  // Sabit / ortalama gelirde 2022 ve sonrası kaza: girilen tutar; diğerlerinde kurallarla bulunan gelir.
  const monthlyNetAtEvent =
    foreign != null ||
    eventDateMinWage == null || ((incomeMode === "fixed" || incomeMode === "average") && eventDate > AGI_LAST_DATE)
      ? baseMonthlyAtEvent
      : rules.breakdown(eventDate, "ACTIVE").monthly;

  const getMonthlyNetForDate = (date: string): number => rules.breakdown(date).monthly;

  const monthlyNetAtCalculation = rules.breakdown(calcDate, "ACTIVE").monthly;
  const passiveMonthlyAtCalculation = rules.breakdown(calcDate, "PASSIVE").monthly;

  return {
    incomeMode,
    monthlyNetAtEvent,
    monthlyNetAtCalculation,
    dailyNetAtCalculation: dailyFromMonthly(monthlyNetAtCalculation),
    coefficient,
    eventDateMinWage,
    getMonthlyNetForDate,
    breakdownForDate: rules.breakdown,
    extraBoundaries: rules.boundaries,
    passiveMonthlyAtCalculation,
    calcDate,
  };
}
