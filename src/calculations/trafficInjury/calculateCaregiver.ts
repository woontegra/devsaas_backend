import { NET_MIN_WAGE_PERIODS } from "../../data/netMinWage.js";
import { futureIncomeRefDate } from "../incomeCore.js";
import { getGrossMinWageForDate } from "../../data/grossMinWage.js";
import { convertTlAmount, resolveForeignCurrency } from "../foreignCurrency.js";
import type { CaregiverExpenseRow, TrafficInjuryDraft } from "../types.js";
import { buildFuturePeriods } from "./buildFuturePeriods.js";
import { actuarialDays360Inclusive } from "./dayCount360.js";
import { deriveTemporaryPeriodDayCount } from "./temporaryPeriodDayCount.js";
import { addDaysIso, minIso, parseIsoDateParts, splitByMinWagePeriods } from "./dateUtils.js";
import { discountRawForKn, increaseRateFor, knRawForPeriod } from "./knFormat.js";
import { dailyFromMonthly, roundMoney } from "./money.js";
import type { CaregiverPeriodRow, CaregiverResult } from "./types.js";

/**
 * Bakıcı gideri.
 * - Süre kaza tarihinden başlar: gün (takvim günü, hastane raporu gibi), ay (takvim ayı; küsurat 30 gün) veya ömür boyu.
 * - Ücret aylıktır: brüt asgari ücret (dönem dönem) veya kullanıcının yazdığı sabit tutar.
 * - Hesap tarihine kadar: asgari ücret dönemlerine bölünür, her parça kendi ücretiyle.
 * - Hesap tarihinden sonra: maluliyetteki gibi artış (KN) ve iskonto.
 */

/** 30/360 düzeninde başlangıç dahil n günlük sürenin bitiş tarihi. */
export function addActuarialDays360(startDate: string, days: number): string | null {
  const p = parseIsoDateParts(startDate);
  if (!p || !Number.isFinite(days) || days < 1) return null;
  const d0 = Math.min(p.d, 30);
  const t = p.y * 360 + (p.m - 1) * 30 + (d0 - 1) + Math.round(days) - 1;
  const y = Math.floor(t / 360);
  const r = t % 360;
  const m = Math.floor(r / 30) + 1;
  let d = (r % 30) + 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > lastDay) d = lastDay;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function caregiverDurationDays(row: CaregiverExpenseRow): number | null {
  const v = row.durationValue;
  if (v == null || !Number.isFinite(v) || v <= 0) return null;
  if (row.durationType === "DAY") return Math.round(v);
  if (row.durationType === "MONTH") return Math.round(v * 30);
  return null;
}

/**
 * Hesaba girecek tek bakıcı satırı: süre türü (gün/ay/ömür boyu) seçilmiş ilk satır.
 * Süre türü olmayan eski satırlar önceden de hesaba girmiyordu; öyle kalır.
 */
export function activeCaregiverRow(draft: TrafficInjuryDraft): CaregiverExpenseRow | null {
  return (draft.caregiverExpenses ?? []).find((r) => !!r.durationType) ?? null;
}

export function calculateCaregiver(
  draft: TrafficInjuryDraft,
  probableLifeEndDate: string | null,
  warnings: string[],
  /** Yaralanan vefat ettiyse vefat tarihi: bakıcı gideri bu tarihi geçmez. */
  injuredDeathDate: string | null = null
): CaregiverResult | null {
  const row = activeCaregiverRow(draft);
  if (!row) return null;

  const eventDate = draft.common.eventDate;
  const calcDate = draft.common.calculationDate;
  const startDate = row.startDate || eventDate;
  const durationType = row.durationType ?? null;
  const wageMode: "minWage" | "custom" = row.wageMode ?? "minWage";
  const customMonthlyWage = wageMode === "custom" ? roundMoney(row.amount ?? 0) : null;

  let computedEnd: string | null = null;
  if (durationType === "LIFETIME") {
    computedEnd = probableLifeEndDate;
  } else if (durationType === "DAY" || durationType === "MONTH") {
    const days = caregiverDurationDays(row);
    // Süre girilmemiş ve bitiş de yoksa bakıcı gideri seçimlik bırakılmıştır: hesaba girmez.
    if (!days && !row.endDate) return null;
    // Gün: takvimden sayılır (hastane raporu gibi). Ay: takvim ayı (30/360 düzeni).
    computedEnd = days ? (durationType === "DAY" ? addDaysIso(startDate, days - 1) : addActuarialDays360(startDate, days)) : null;
  }
  const rawEndDate = row.endDate || computedEnd;
  const endDate = rawEndDate && injuredDeathDate && injuredDeathDate < rawEndDate ? injuredDeathDate : rawEndDate;
  if (!startDate || !endDate || startDate > endDate) {
    warnings.push("Bakıcı gideri: başlangıç/bitiş tarihi bulunamadığı için hesaplanmadı.");
    return null;
  }

  const overrides = new Map<string, number>();
  for (const o of row.wageOverrides ?? []) {
    if (o && o.periodStart && Number.isFinite(o.amount) && o.amount > 0) overrides.set(o.periodStart, roundMoney(o.amount));
  }
  const overrideFor = (date: string): number | null => {
    const period = NET_MIN_WAGE_PERIODS.find((p) => date >= p.startDate && date <= p.endDate);
    return period ? overrides.get(period.startDate) ?? null : null;
  };

  // Yabancı para birimiyle hesap: bakıcı gideri Türk brüt asgari ücretiyle bulunur, kurla çevrilir.
  // Kullanıcının kendi girdiği aylık ücret (custom) zaten o para birimindedir.
  const fxRate = resolveForeignCurrency(draft)?.rate ?? null;
  const monthlyFor = (date: string): number => {
    if (wageMode === "custom") return customMonthlyWage ?? 0;
    const ov = overrideFor(date);
    if (ov != null) return convertTlAmount(ov, fxRate);
    const w = getGrossMinWageForDate(date);
    if (w == null) {
      warnings.push(`Bakıcı gideri: ${date} için brüt asgari ücret bulunamadı.`);
      return 0;
    }
    return convertTlAmount(w, fxRate);
  };

  // Ay seçildiyse süre ay olarak hesaplanır: aylık ücret × ay (ay = gün / 30).
  const byMonth = durationType === "MONTH";
  // Gün seçildiyse günler hastane raporundaki gibi takvimden sayılır.
  const countDays = durationType === "DAY" ? deriveTemporaryPeriodDayCount : actuarialDays360Inclusive;
  const monthsOf = (days: number) => Math.round((days / 30) * 10000) / 10000;
  const amountFor = (monthly: number, daily: number, days: number) =>
    byMonth ? monthly * (days / 30) : daily * days;

  // Hesap tarihine kadar (işlemiş)
  const processedRows: CaregiverPeriodRow[] = [];
  const processedEnd = minIso(endDate, calcDate);
  if (startDate <= processedEnd) {
    for (const seg of splitByMinWagePeriods({ startDate, endDate: processedEnd })) {
      const dayCount = countDays(seg.startDate, seg.endDate);
      if (dayCount <= 0) continue;
      const monthlyWage = monthlyFor(seg.startDate);
      const dailyWage = dailyFromMonthly(monthlyWage);
      processedRows.push({
        startDate: seg.startDate,
        endDate: seg.endDate,
        dayCount,
        monthlyWage,
        dailyWage,
        wageOverridden: wageMode !== "custom" && overrideFor(seg.startDate) != null,
        months: byMonth ? monthsOf(dayCount) : undefined,
        periodDamage: roundMoney(amountFor(monthlyWage, dailyWage, dayCount)),
        kind: "processed",
      });
    }
  }

  // Hesap tarihinden sonra (işleyecek) — artış ve iskonto
  const futureRows: CaregiverPeriodRow[] = [];
  if (endDate > calcDate) {
    const futureStart = addDaysIso(calcDate, 1);
    for (const seg of buildFuturePeriods(calcDate, endDate, null)) {
      if (seg.endDate < futureStart) continue;
      // O yılın asgari ücreti belliyse o yılın ücreti, değilse son bilinen asgari ücret.
      const refDate = futureIncomeRefDate(calcDate, seg.startDate);
      const monthlyWage = monthlyFor(refDate);
      const dailyWage = dailyFromMonthly(monthlyWage);
      const futureOverridden = wageMode !== "custom" && overrideFor(refDate) != null;
      const dayCount = countDays(seg.startDate, seg.endDate);
      if (dayCount <= 0) continue;
      const kn = knRawForPeriod(seg.periodIndex, increaseRateFor(draft.calculationType));
      const discountFactor = discountRawForKn(kn);
      const increasedAmount = roundMoney(amountFor(monthlyWage, dailyWage, dayCount) * kn);
      const discountedAmount = roundMoney(increasedAmount / kn);
      futureRows.push({
        startDate: seg.startDate,
        endDate: seg.endDate,
        dayCount,
        months: byMonth ? monthsOf(dayCount) : undefined,
        monthlyWage,
        dailyWage,
        wageOverridden: futureOverridden,
        kn,
        discountFactor,
        increasedAmount,
        discountedAmount,
        periodDamage: discountedAmount,
        kind: "future",
      });
    }
  }

  const processedTotal = roundMoney(processedRows.reduce((s, r) => s + r.periodDamage, 0));
  const futureTotal = roundMoney(futureRows.reduce((s, r) => s + r.periodDamage, 0));
  return {
    startDate,
    endDate,
    durationType,
    durationValue: row.durationValue ?? null,
    durationDays: caregiverDurationDays(row),
    wageMode,
    customMonthlyWage,
    endDateEdited: !!row.endDate && !!computedEnd && row.endDate !== computedEnd,
    processedRows,
    futureRows,
    processedTotal,
    futureTotal,
    total: roundMoney(processedTotal + futureTotal),
  };
}
