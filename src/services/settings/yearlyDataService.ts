/**
 * Yıllık veriler — yönetim panelinden eklenen dönemler.
 *
 * Programın içindeki tablolar olduğu gibi kalır. Panelden eklenen satırlar bu tabloların üstüne eklenir:
 * aynı dönem varsa onun yerine geçer. Panel satırı silinirse tablo programdaki haline döner.
 *
 * Denkleştirici verileri (endeks, memur maaşı) yalnızca sunucuda kullanılır; herkese açık uca verilmez.
 */

import { prisma } from "../../prisma/index.js";
import { NET_MIN_WAGE_PERIODS, type MinWagePeriod } from "../../data/netMinWage.js";
import { applyGrossMinWageYears } from "../../data/grossMinWage.js";
import { applyExtraGrossToNetYears } from "../../data/grossToNet.js";
import { LEGAL_INTEREST_RATE_PERIODS, type LegalInterestRatePeriod } from "../../data/legalInterestRates.js";
import { ADVANCE_INTEREST_RATE_PERIODS } from "../../data/advanceInterestRates.js";
import { DK_MIN_WAGE, type MinWageRow } from "../../data/denklestirici/minWage.js";
import { DK_MONTHLY, type MonthlyRow } from "../../data/denklestirici/monthly.js";
import { DK_CIVIL_SERVANT, type CivilServantRow } from "../../data/denklestirici/civilServant.js";
import { refreshDenklestiriciCaches } from "../../calculations/denklestirici/calculateDenklestirici.js";

export const YEARLY_DATA_SETTING_KEY = "yearlyData";

export type YearlyMinWageRow = { startDate: string; endDate: string; netAmount: number };
export type YearlyLegalInterestRow = { startDate: string; annualRatePercent: number };
export type YearlyZmtsLimitRow = { from: string; amount: number };
/** Denkleştirici: aylık TÜFE ve Yİ-ÜFE endeksi (2003=100) */
export type YearlyIndexRow = { month: string; cpi: number | null; ppi: number | null };
/** Denkleştirici: en düşük memur maaşı (A = aile yardımı dahil, B = hariç) */
export type YearlyCivilServantRow = { series: "A" | "B"; month: string; amount: number };
/** Brütten nete çevirme: bir yılın vergi dilimleri, brüt asgari ücret ve SGK tavanı */
export type YearlyGrossToNetRow = {
  year: number;
  /** 5 dilim; sonuncunun üst sınırı yok (null) */
  brackets: Array<{ upTo: number | null; rate: number }>;
  /** Yıl içinde dönemler (ör. 1–6 ve 7–12. aylar) */
  periods: Array<{ fromMonth: number; toMonth: number; minWageGross: number; sgkCeiling: number }>;
  minWageExemption: boolean;
};

export type YearlyData = {
  netMinWage: YearlyMinWageRow[];
  legalInterest: YearlyLegalInterestRow[];
  /** Avans (ticari) faiz oranı — TCMB avans işlemlerinde uygulanan oran */
  advanceInterest: YearlyLegalInterestRow[];
  zmtsLimits: YearlyZmtsLimitRow[];
  dkIndexes: YearlyIndexRow[];
  civilServant: YearlyCivilServantRow[];
  grossToNet: YearlyGrossToNetRow[];
};

const empty = (): YearlyData => ({
  netMinWage: [],
  legalInterest: [],
  advanceInterest: [],
  zmtsLimits: [],
  dkIndexes: [],
  civilServant: [],
  grossToNet: [],
});

/** Programdaki (kodda yazan) tabloların ilk hali — her uygulamada bunun üstüne kurulur. */
const BASE_MIN_WAGE: MinWagePeriod[] = NET_MIN_WAGE_PERIODS.map((p) => ({ ...p }));
const BASE_LEGAL_INTEREST: LegalInterestRatePeriod[] = LEGAL_INTEREST_RATE_PERIODS.map((p) => ({ ...p }));
const BASE_ADVANCE_INTEREST: LegalInterestRatePeriod[] = ADVANCE_INTEREST_RATE_PERIODS.map((p) => ({ ...p }));
const BASE_DK_MIN_WAGE: MinWageRow[] = DK_MIN_WAGE.map((r) => [...r] as MinWageRow);
const BASE_DK_MONTHLY: MonthlyRow[] = DK_MONTHLY.map((r) => [...r] as MonthlyRow);
const BASE_DK_CIVIL: CivilServantRow[] = DK_CIVIL_SERVANT.map((r) => ({ ...r }));

let current: YearlyData = empty();

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const isIso = (v: unknown): v is string => typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isYm = (v: unknown): v is string => typeof v === "string" && YM.test(v);
const isPositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function dayBefore(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`) - 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export class YearlyDataError extends Error {}

/** Gelen veriyi denetler ve düzenler; hatalıysa YearlyDataError fırlatır. */
export function normalizeYearlyData(raw: unknown): YearlyData {
  const body = (raw ?? {}) as Partial<Record<keyof YearlyData, unknown>>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const fail = (m: string): never => {
    throw new YearlyDataError(m);
  };

  const netMinWage = list(body.netMinWage).map((r, i) => {
    const row = r as Partial<YearlyMinWageRow>;
    if (!isIso(row.startDate) || !isIso(row.endDate) || row.endDate < row.startDate)
      fail(`Asgari ücret ${i + 1}. satır: başlangıç ve bitiş tarihi doğru girilmelidir.`);
    if (!isPositive(row.netAmount)) fail(`Asgari ücret ${i + 1}. satır: tutar sıfırdan büyük olmalıdır.`);
    return { startDate: row.startDate as string, endDate: row.endDate as string, netAmount: round(row.netAmount as number) };
  });

  const legalInterest = list(body.legalInterest).map((r, i) => {
    const row = r as Partial<YearlyLegalInterestRow>;
    if (!isIso(row.startDate)) fail(`Yasal faiz ${i + 1}. satır: başlangıç tarihi doğru girilmelidir.`);
    if (!isPositive(row.annualRatePercent) || (row.annualRatePercent as number) > 1000) fail(`Yasal faiz ${i + 1}. satır: oran sıfırdan büyük olmalıdır.`);
    return { startDate: row.startDate as string, annualRatePercent: round(row.annualRatePercent as number) };
  });

  const advanceInterest = list(body.advanceInterest).map((r, i) => {
    const row = r as Partial<YearlyLegalInterestRow>;
    if (!isIso(row.startDate)) fail(`Avans faizi ${i + 1}. satır: başlangıç tarihi doğru girilmelidir.`);
    if (!isPositive(row.annualRatePercent) || (row.annualRatePercent as number) > 1000) fail(`Avans faizi ${i + 1}. satır: oran sıfırdan büyük olmalıdır.`);
    return { startDate: row.startDate as string, annualRatePercent: round(row.annualRatePercent as number) };
  });

  const zmtsLimits = list(body.zmtsLimits).map((r, i) => {
    const row = r as Partial<YearlyZmtsLimitRow>;
    if (!isIso(row.from)) fail(`ZMTS limiti ${i + 1}. satır: geçerlilik tarihi doğru girilmelidir.`);
    if (!isPositive(row.amount)) fail(`ZMTS limiti ${i + 1}. satır: tutar sıfırdan büyük olmalıdır.`);
    return { from: row.from as string, amount: round(row.amount as number) };
  });

  const dkIndexes = list(body.dkIndexes).map((r, i) => {
    const row = r as Partial<YearlyIndexRow>;
    if (!isYm(row.month)) fail(`Endeks ${i + 1}. satır: ay doğru girilmelidir.`);
    const cpi = isPositive(row.cpi) ? round(row.cpi, 4) : null;
    const ppi = isPositive(row.ppi) ? round(row.ppi, 4) : null;
    if (cpi === null && ppi === null) fail(`Endeks ${i + 1}. satır: TÜFE ya da Yİ-ÜFE değerinden en az biri girilmelidir.`);
    return { month: row.month as string, cpi, ppi };
  });

  const civilServant = list(body.civilServant).map((r, i) => {
    const row = r as Partial<YearlyCivilServantRow>;
    if (row.series !== "A" && row.series !== "B") fail(`Memur maaşı ${i + 1}. satır: seri seçilmelidir.`);
    if (!isYm(row.month)) fail(`Memur maaşı ${i + 1}. satır: geçerli olduğu ay doğru girilmelidir.`);
    if (!isPositive(row.amount)) fail(`Memur maaşı ${i + 1}. satır: tutar sıfırdan büyük olmalıdır.`);
    return { series: row.series as "A" | "B", month: row.month as string, amount: round(row.amount as number) };
  });

  const grossToNet = list(body.grossToNet).map((r, i) => {
    const row = r as Partial<YearlyGrossToNetRow>;
    const year = Number(row.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) fail(`Brüt-net ${i + 1}. satır: yıl doğru girilmelidir.`);
    const brackets = list(row.brackets).map((b, k) => {
      const br = b as { upTo?: unknown; rate?: unknown };
      const rate = Number(br.rate);
      if (!Number.isFinite(rate) || rate <= 0 || rate >= 1) fail(`${year} vergi dilimi ${k + 1}: oran 0 ile 1 arasında olmalıdır (ör. 0,15).`);
      const upTo = br.upTo === null || br.upTo === undefined ? null : Number(br.upTo);
      if (upTo !== null && !isPositive(upTo)) fail(`${year} vergi dilimi ${k + 1}: üst sınır sıfırdan büyük olmalıdır.`);
      return { upTo: upTo === null ? null : round(upTo), rate: round(rate, 4) };
    });
    if (brackets.length < 2) fail(`${year}: en az iki vergi dilimi girilmelidir.`);
    brackets.forEach((b, k) => {
      const last = k === brackets.length - 1;
      if (last && b.upTo !== null) fail(`${year}: son vergi diliminin üst sınırı boş bırakılmalıdır.`);
      if (!last && b.upTo === null) fail(`${year} vergi dilimi ${k + 1}: üst sınır girilmelidir.`);
      if (k > 0 && !last && (b.upTo as number) <= (brackets[k - 1]!.upTo as number)) fail(`${year}: dilim üst sınırları artan sırada olmalıdır.`);
    });
    const periods = list(row.periods).map((p, k) => {
      const pr = p as Partial<YearlyGrossToNetRow["periods"][number]>;
      const fromMonth = Number(pr.fromMonth);
      const toMonth = Number(pr.toMonth);
      if (!Number.isInteger(fromMonth) || !Number.isInteger(toMonth) || fromMonth < 1 || toMonth > 12 || fromMonth > toMonth)
        fail(`${year} dönem ${k + 1}: aylar doğru girilmelidir.`);
      if (!isPositive(pr.minWageGross)) fail(`${year} dönem ${k + 1}: brüt asgari ücret girilmelidir.`);
      if (!isPositive(pr.sgkCeiling)) fail(`${year} dönem ${k + 1}: SGK tavanı girilmelidir.`);
      return { fromMonth, toMonth, minWageGross: round(pr.minWageGross as number), sgkCeiling: round(pr.sgkCeiling as number) };
    });
    if (periods.length === 0) fail(`${year}: en az bir dönem girilmelidir.`);
    return { year, brackets, periods: periods.sort((a, b) => a.fromMonth - b.fromMonth), minWageExemption: row.minWageExemption === true };
  });

  const dup = (keys: string[], label: string) => {
    if (new Set(keys).size !== keys.length) fail(`${label}: aynı dönem iki kez girilmiş.`);
  };
  dup(netMinWage.map((r) => r.startDate), "Asgari ücret");
  dup(legalInterest.map((r) => r.startDate), "Yasal faiz");
  dup(advanceInterest.map((r) => r.startDate), "Avans faizi");
  dup(zmtsLimits.map((r) => r.from), "ZMTS limiti");
  dup(dkIndexes.map((r) => r.month), "Endeks");
  dup(civilServant.map((r) => `${r.series}-${r.month}`), "Memur maaşı");
  dup(grossToNet.map((r) => String(r.year)), "Brüt-net");

  const by = <T>(key: (x: T) => string) => (a: T, b: T) => key(a).localeCompare(key(b));
  return {
    netMinWage: netMinWage.sort(by((r) => r.startDate)),
    legalInterest: legalInterest.sort(by((r) => r.startDate)),
    advanceInterest: advanceInterest.sort(by((r) => r.startDate)),
    zmtsLimits: zmtsLimits.sort(by((r) => r.from)),
    dkIndexes: dkIndexes.sort(by((r) => r.month)),
    civilServant: civilServant.sort(by((r) => `${r.month}-${r.series}`)),
    grossToNet: grossToNet.sort((a, b) => a.year - b.year),
  };
}

/** Panel satırlarını hesaplarda kullanılan tablolara işler (tablolar yerinde güncellenir). */
export function applyToTables(data: YearlyData): void {
  const overlaps = (s: string, e: string) => data.netMinWage.some((r) => r.startDate <= e && r.endDate >= s);

  // Net asgari ücret (ölüm/yaralanma hesapları)
  const wages = BASE_MIN_WAGE.filter((b) => !overlaps(b.startDate, b.endDate)).map((p) => ({ ...p }));
  wages.push(...data.netMinWage.map((r) => ({ ...r })));
  wages.sort((a, b) => a.startDate.localeCompare(b.startDate));
  NET_MIN_WAGE_PERIODS.splice(0, NET_MIN_WAGE_PERIODS.length, ...wages);

  // Brüt asgari ücret (bakıcı gideri): panelin "Brüt-net" yıllarındaki brüt asgari ücret
  applyGrossMinWageYears(data.grossToNet);
  // Brütten nete çevirme (brüt katsayı): panelden eklenen yılların vergi dilimleri
  applyExtraGrossToNetYears(data.grossToNet);

  // Aynı asgari ücret Denkleştirici tablosuna da işlenir
  const dkWages = BASE_DK_MIN_WAGE.filter((b) => !overlaps(b[0], b[1])).map((r) => [...r] as MinWageRow);
  dkWages.push(...data.netMinWage.map((r) => [r.startDate, r.endDate, r.netAmount] as MinWageRow));
  dkWages.sort((a, b) => a[0].localeCompare(b[0]));
  DK_MIN_WAGE.splice(0, DK_MIN_WAGE.length, ...dkWages);

  // Yasal faiz: her dönem bir sonrakinin başlangıcından bir gün önce biter.
  const starts = new Map<string, LegalInterestRatePeriod>();
  for (const b of BASE_LEGAL_INTEREST) starts.set(b.startDate, { ...b });
  for (const r of data.legalInterest) starts.set(r.startDate, { startDate: r.startDate, endDate: null, annualRatePercent: r.annualRatePercent });
  const rates = [...starts.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
  rates.forEach((p, i) => {
    const next = rates[i + 1];
    p.endDate = next ? dayBefore(next.startDate) : null;
  });
  LEGAL_INTEREST_RATE_PERIODS.splice(0, LEGAL_INTEREST_RATE_PERIODS.length, ...rates);

  // Avans (ticari) faizi: yasal faizle aynı düzen.
  const advStarts = new Map<string, LegalInterestRatePeriod>();
  for (const b of BASE_ADVANCE_INTEREST) advStarts.set(b.startDate, { ...b });
  for (const r of data.advanceInterest ?? []) advStarts.set(r.startDate, { startDate: r.startDate, endDate: null, annualRatePercent: r.annualRatePercent });
  const advRates = [...advStarts.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
  advRates.forEach((p, i) => {
    const next = advRates[i + 1];
    p.endDate = next ? dayBefore(next.startDate) : null;
  });
  ADVANCE_INTEREST_RATE_PERIODS.splice(0, ADVANCE_INTEREST_RATE_PERIODS.length, ...advRates);

  // Denkleştirici endeksleri: girilen değer o ayın TÜFE / Yİ-ÜFE'sinin yerine geçer
  const months = new Map<string, MonthlyRow>(BASE_DK_MONTHLY.map((r) => [r[0], [...r] as MonthlyRow]));
  for (const r of data.dkIndexes) {
    const row = months.get(r.month) ?? ([r.month, null, null, null, null, null] as MonthlyRow);
    if (r.cpi !== null) row[4] = r.cpi;
    if (r.ppi !== null) row[5] = r.ppi;
    months.set(r.month, row);
  }
  const monthly = [...months.values()].sort((a, b) => a[0].localeCompare(b[0]));
  DK_MONTHLY.splice(0, DK_MONTHLY.length, ...monthly);

  // Memur maaşı: aynı seri ve aydaki programdaki satırların yerine geçer
  const civil = BASE_DK_CIVIL.filter((b) => !data.civilServant.some((r) => r.series === b.seri && r.month === b.ay)).map((r) => ({ ...r }));
  civil.push(
    ...data.civilServant.map((r) => ({ seri: r.series, ay: r.month, tutar: r.amount, durum: "Gerçekleşen", kaynak: "Yönetim paneli" }))
  );
  DK_CIVIL_SERVANT.splice(0, DK_CIVIL_SERVANT.length, ...civil);

  refreshDenklestiriciCaches();
}

export function getYearlyData(): YearlyData {
  return current;
}

/** Sunucu açılışında çağrılır: kayıtlı panel verisini okuyup tablolara işler. */
export async function loadYearlyData(): Promise<void> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: YEARLY_DATA_SETTING_KEY } });
    current = row ? normalizeYearlyData(row.valueJson) : empty();
  } catch (err) {
    console.error("[yearlyData] okunamadı, programdaki tablolar kullanılıyor", err);
    current = empty();
  }
  applyToTables(current);
}

export async function saveYearlyData(raw: unknown): Promise<YearlyData> {
  const next = normalizeYearlyData(raw);
  await prisma.appSetting.upsert({
    where: { key: YEARLY_DATA_SETTING_KEY },
    create: { key: YEARLY_DATA_SETTING_KEY, valueJson: next },
    update: { valueJson: next },
  });
  current = next;
  applyToTables(current);
  return current;
}

/** Panelde bilgi olarak göstermek için programdaki tabloların özeti (yalnızca yöneticiye). */
export function getBuiltInTables() {
  const lastIndex = [...BASE_DK_MONTHLY].reverse().find((r) => typeof r[4] === "number" || typeof r[5] === "number");
  const lastCivil = (s: "A" | "B") =>
    [...BASE_DK_CIVIL].filter((r) => r.seri === s).sort((a, b) => a.ay.localeCompare(b.ay)).pop() ?? null;
  return {
    netMinWage: BASE_MIN_WAGE.map((p) => ({ ...p })),
    legalInterest: BASE_LEGAL_INTEREST.map((p) => ({ ...p })),
    advanceInterest: BASE_ADVANCE_INTEREST.map((p) => ({ ...p })),
    dkLastIndex: lastIndex ? { month: lastIndex[0], cpi: lastIndex[4], ppi: lastIndex[5] } : null,
    dkLastCivil: { A: lastCivil("A"), B: lastCivil("B") },
  };
}

/** Giriş yapmış herkese açık kısım (ekran tarafının kendi tabloları için). */
export function getPublicYearlyData() {
  return { netMinWage: current.netMinWage, zmtsLimits: current.zmtsLimits, grossToNet: current.grossToNet };
}
