import { getTrh2010LifeExpectancy } from "../../data/trh2010.js";
import { getTrh2010DecimalLifeExpectancy } from "../../data/trh2010Decimal.js";
import type { Trh2010LifeEntry } from "../../data/trh2010.js";
import {
  addLifeExpectancyActuarial30DayFromEntry,
  addLifeExpectancyToDate,
  calendarAgeAtEvent,
  completedAgeYears,
} from "../trafficInjury/dateUtils.js";

export type LifeExpectancyDateAddMode = "calendar" | "actuarial30";

export interface PersonLifeExpectancyResult {
  completedAgeYears: number | null;
  ageAtAnchor: { years: number; months: number; days: number } | null;
  lifeExpectancyYmd: Trh2010LifeEntry;
  remainingLifetime: {
    years: number;
    months: number;
    days: number;
    decimalYears: number | null;
  };
  probableLifeEndDate: string | null;
}

export interface ResolvePersonLifeExpectancyOptions {
  /**
   * calendar = TRAFFIC_INJURY (varsayılan, takvimsel Date ekleme)
   * actuarial30 = TRAFFIC_DEATH (30 gün/12 ay taşımalı bilirkişi yöntemi)
   */
  dateAddMode?: LifeExpectancyDateAddMode;
  /** Elle girilen bakiye ömür (ondalıklı yıl). Verilirse TRH 2010 yerine kullanılır. */
  manualYears?: number | null;
}

/** Ondalıklı yılı yıl/ay/gün'e çevirir: 25,08 → 25 yıl 0 ay 29 gün (ay 12'de, gün 30'da taşınır). */
export function decimalYearsToEntry(decimalYears: number): Trh2010LifeEntry {
  let year = Math.floor(decimalYears);
  const monthsFloat = (decimalYears - year) * 12;
  let month = Math.floor(monthsFloat + 1e-9);
  let day = Math.round((monthsFloat - month) * 30);
  if (day >= 30) {
    day -= 30;
    month += 1;
  }
  if (month >= 12) {
    month -= 12;
    year += 1;
  }
  return { year, month, day };
}

/**
 * Kişi bazlı TRH bakiye ömür.
 * TRH Y/M/D ve decimal kaynağı aynıdır; yalnızca Y/M/D’nin anchor’a eklenme yöntemi mode ile ayrılır.
 */
export function resolvePersonLifeExpectancy(
  birthDate: string,
  anchorDate: string,
  gender: "male" | "female",
  options?: ResolvePersonLifeExpectancyOptions
): PersonLifeExpectancyResult | null {
  const ageYears = completedAgeYears(birthDate, anchorDate);
  if (ageYears == null) return null;

  const ageKey = ageYears;
  const ageAtAnchor = calendarAgeAtEvent(birthDate, anchorDate);
  const manual = options?.manualYears != null && options.manualYears > 0 ? options.manualYears : null;
  const lifeExpectancyYmd = manual != null ? decimalYearsToEntry(manual) : getTrh2010LifeExpectancy(ageKey, gender);
  const decimalLifeExpectancy = manual != null ? manual : getTrh2010DecimalLifeExpectancy(ageKey, gender);
  const dateAddMode = options?.dateAddMode ?? "calendar";
  const probableLifeEndDate =
    dateAddMode === "actuarial30"
      ? addLifeExpectancyActuarial30DayFromEntry(anchorDate, lifeExpectancyYmd)
      : addLifeExpectancyToDate(anchorDate, lifeExpectancyYmd);

  return {
    completedAgeYears: ageYears,
    ageAtAnchor,
    lifeExpectancyYmd,
    remainingLifetime: {
      years: lifeExpectancyYmd.year,
      months: lifeExpectancyYmd.month,
      days: lifeExpectancyYmd.day,
      decimalYears: decimalLifeExpectancy,
    },
    probableLifeEndDate,
  };
}
