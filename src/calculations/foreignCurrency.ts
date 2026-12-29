/**
 * Yurt dışında yaşayan için yabancı para birimiyle hesap (seçimlik).
 * - Gelir: girilen sabit tutar (aktif) ve pasif dönem tutarı hesap boyunca sabit; Türk asgari ücretine bağlanmaz.
 * - TL olan kalemler (sigorta şirketi ödemeleri ve limitleri, bakıcı gideri asgari ücreti, yetiştirme gideri)
 *   seçilen tarihteki kurla yabancı paraya çevrilir.
 */
import { DK_DAILY } from "../data/denklestirici/daily.js";
import type { InsurancePaymentRecord } from "./types.js";

export type ForeignCurrencyCode = "EUR" | "USD" | "GBP";

export interface ForeignCurrencySettings {
  code: ForeignCurrencyCode;
  /** Kurun tarihi (yoksa hesap tarihi) */
  rateDate?: string;
  /** 1 yabancı para = ? TL (yoksa TCMB döviz alış kuru tablodan) */
  rate?: number;
  /** Pasif dönem aylık geliri (yabancı para) */
  passiveMonthly?: number;
}

export const CURRENCY_SYMBOL: Record<ForeignCurrencyCode, string> = { EUR: "€", USD: "$", GBP: "£" };
export const CURRENCY_NAME: Record<ForeignCurrencyCode, string> = { EUR: "Euro", USD: "ABD Doları", GBP: "İngiliz Sterlini" };

/** TCMB döviz alış kuru (programdaki Denkleştirici Adalet tablosu): tarihteki ya da ondan önceki son iş günü. */
export function tcmbRate(code: ForeignCurrencyCode, date: string): { rate: number; date: string } | null {
  if (code === "GBP" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const col = code === "USD" ? 1 : 2;
  let lo = 0;
  let hi = DK_DAILY.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (DK_DAILY[mid]![0] <= date) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  // Tablodaki son günden çok sonraki (ya da çok önceki boşluklu) tarihler için eski kur verilmez: en fazla 10 gün geriye bakılır.
  const limit = new Date(`${date}T00:00:00Z`).getTime() - 10 * 86400000;
  for (let i = found; i >= 0 && i > found - 15; i--) {
    const row = DK_DAILY[i]!;
    if (new Date(`${row[0]}T00:00:00Z`).getTime() < limit) break;
    const v = row[col];
    if (typeof v === "number" && v > 0) return { rate: v, date: row[0] };
  }
  return null;
}

export interface ResolvedForeign {
  code: ForeignCurrencyCode;
  symbol: string;
  name: string;
  /** 1 yabancı para = rate TL; bulunamazsa null (TL kalemler çevrilemez) */
  rate: number | null;
  rateDate: string;
  rateAuto: boolean;
  passiveMonthly: number;
}

export function resolveForeignCurrency(d: {
  foreignCurrency?: ForeignCurrencySettings | null;
  common?: { calculationDate?: string };
}): ResolvedForeign | null {
  const f = d.foreignCurrency;
  if (!f || (f.code !== "EUR" && f.code !== "USD" && f.code !== "GBP")) return null;
  const rateDate = f.rateDate && /^\d{4}-\d{2}-\d{2}$/.test(f.rateDate) ? f.rateDate : d.common?.calculationDate ?? "";
  const manual = typeof f.rate === "number" && Number.isFinite(f.rate) && f.rate > 0 ? f.rate : null;
  const auto = manual == null ? tcmbRate(f.code, rateDate) : null;
  return {
    code: f.code,
    symbol: CURRENCY_SYMBOL[f.code],
    name: CURRENCY_NAME[f.code],
    rate: manual ?? auto?.rate ?? null,
    rateDate: manual != null ? rateDate : auto?.date ?? rateDate,
    rateAuto: manual == null && auto != null,
    passiveMonthly: typeof f.passiveMonthly === "number" && Number.isFinite(f.passiveMonthly) && f.passiveMonthly > 0 ? f.passiveMonthly : 0,
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const conv = (v: number | undefined, rate: number) => (typeof v === "number" && Number.isFinite(v) ? r2(v / rate) : v);

/** TL girilen sigorta şirketi ödemesi ve limitlerini yabancı paraya çevirir (faiz doğrusal olduğundan önce çevirmek aynı sonucu verir). */
export function convertPaymentRecords(rows: InsurancePaymentRecord[] | undefined, rate: number): InsurancePaymentRecord[] | undefined {
  if (!rows) return rows;
  return rows.map((p) => ({
    ...p,
    paymentAmount: conv(p.paymentAmount, rate) as number,
    liabilityLimit: conv(p.liabilityLimit, rate) as number,
    ...(p.accidentLimit != null ? { accidentLimit: conv(p.accidentLimit, rate) } : {}),
    ...(p.garameEntries
      ? {
          garameEntries: p.garameEntries.map((g) => ({
            ...g,
            claimAmount: conv(g.claimAmount, rate),
            garameBasisAmount: conv(g.garameBasisAmount, rate),
            accidentLimitShare: conv(g.accidentLimitShare, rate),
            payableAfterPersonLimit: conv(g.payableAfterPersonLimit, rate),
          })),
        }
      : {}),
    ...(p.deathGarameRows
      ? {
          deathGarameRows: p.deathGarameRows.map((g) => ({
            ...g,
            paymentAmount: conv(g.paymentAmount, rate),
            liabilityLimit: conv(g.liabilityLimit, rate),
            accidentLimit: conv(g.accidentLimit, rate),
          })),
        }
      : {}),
  }));
}

export function convertTlAmount(v: number, rate: number | null): number {
  return rate && rate > 0 ? r2(v / rate) : v;
}

/**
 * Yabancı para birimiyle "Dönem dönem ücret": tarihi kapsayan dönemin tutarı (net kabul edilir).
 * İlk dönemden önce ilk dönemin, son dönemden sonra son dönemin tutarı sabit devam eder.
 */
export function foreignPeriodAmount(
  rows: Array<{ startDate: string; endDate: string; amount: number }> | undefined,
  date: string
): number | null {
  const list = (rows ?? [])
    .filter((r) => r && r.startDate && r.endDate && r.startDate <= r.endDate && r.amount > 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (list.length === 0) return null;
  const hit = list.find((r) => r.startDate <= date && date <= r.endDate);
  if (hit) return hit.amount;
  const before = list.filter((r) => r.endDate < date);
  return before.length > 0 ? before[before.length - 1]!.amount : list[0]!.amount;
}
