/**
 * Denkleştirici adalet hesabı.
 * Geçmişte ödenmiş bir paranın dava tarihindeki gerçek alım gücü karşılığını,
 * yedi göstergenin (Dolar, Euro, gram altın, TÜFE, Yİ-ÜFE, net asgari ücret,
 * en düşük memur maaşı) artış oranlarının ortalamasıyla bulur.
 *
 * Veriler yalnızca sunucuda tutulur (data/denklestirici). Sonuçta sadece
 * hesapta kullanılan değerler döner.
 */
import { DK_DAILY } from "../../data/denklestirici/daily.js";
import { DK_MONTHLY } from "../../data/denklestirici/monthly.js";
import { DK_MIN_WAGE } from "../../data/denklestirici/minWage.js";
import { DK_CIVIL_SERVANT, type CivilServantRow } from "../../data/denklestirici/civilServant.js";

export type CivilServantSeries = "A" | "B";
export type CurrencyChoice = "USD" | "EUR";

export interface DenklestiriciPaymentInput {
  id?: string;
  /** YYYY-MM-DD */
  date: string;
  /** Ödendiği tarihteki para birimiyle (2005 öncesi eski TL) */
  amount: number;
}

export interface DenklestiriciInput {
  /** YYYY-MM-DD */
  caseDate: string;
  civilServantSeries: CivilServantSeries;
  /** Döviz göstergesi: kullanıcı Dolar ya da Euro'dan birini seçer */
  currency: CurrencyChoice;
  payments: DenklestiriciPaymentInput[];
}

export type IndicatorKey = "USD" | "EUR" | "GOLD" | "CPI" | "PPI" | "MIN_WAGE" | "CIVIL_SERVANT";

export const INDICATOR_LABELS: Record<IndicatorKey, string> = {
  USD: "ABD Doları (TCMB alış)",
  EUR: "Euro (TCMB alış)",
  GOLD: "Gram altın",
  CPI: "TÜFE",
  PPI: "Yİ-ÜFE",
  MIN_WAGE: "Net asgari ücret",
  CIVIL_SERVANT: "En düşük memur maaşı",
};

export interface IndicatorResult {
  key: IndicatorKey;
  label: string;
  status: "OK" | "EXCLUDED" | "MISSING";
  paymentValue: number | null;
  paymentValueDate: string | null;
  caseValue: number | null;
  caseValueDate: string | null;
  ratio: number | null;
  note?: string;
}

/**
 * 2. yöntem (bilirkişi raporu usulü):
 * - TÜFE ve Yİ-ÜFE tek kalem: iki endeksin yüzde değişimlerinin ortalaması
 * - Döviz, gram altın, net asgari ücret, memur maaşı: ödeme günü alınan miktar × dava tarihindeki değer
 * - Ara değerler (miktar, yüzde) 2 haneye yuvarlanır; sonuç kalemlerin ortalamasıdır.
 */
export interface Method2Item {
  key: "CPI_PPI" | "USD" | "EUR" | "GOLD" | "MIN_WAGE" | "CIVIL_SERVANT";
  label: string;
  paymentValue: number | null;
  paymentValueDate: string | null;
  caseValue: number | null;
  caseValueDate: string | null;
  /** Ödeme günü alınan miktar (TÜFE/ÜFE için yok) */
  quantity: number | null;
  /** TÜFE/ÜFE: yüzde değişimler */
  cpiChangePercent?: number;
  ppiChangePercent?: number;
  averageChangePercent?: number;
  valueTl: number;
}

export interface Method2Result {
  items: Method2Item[];
  totalTl: number;
  averageValue: number;
}

export interface PaymentResult {
  id?: string;
  date: string;
  enteredAmount: number;
  isOldLira: boolean;
  /** Bugünkü TL karşılığı (eski TL / 1.000.000) */
  amountTl: number;
  indicators: IndicatorResult[];
  averageRatio: number | null;
  updatedValue: number | null;
  /** 2. yöntem sonucu (yalnızca ödeme hesaplanabildiyse) */
  method2: Method2Result | null;
  ok: boolean;
  notes: string[];
}

export interface DenklestiriciResult {
  caseDate: string;
  civilServantSeries: CivilServantSeries;
  currency: CurrencyChoice;
  payments: PaymentResult[];
  totalPaidTl: number;
  totalUpdatedValue: number | null;
  /** 2. yöntemle toplam güncel değer */
  totalUpdatedValueMethod2: number | null;
  notes: string[];
}

export interface DenklestiriciValidationError {
  field: string;
  message: string;
}

const OLD_LIRA_CUTOFF = "2005-01-01";
const EURO_START = "1999-01-01";
const DAILY_GOLD_START = "1995-07-27";
const MAX_PAYMENTS = 50;
const MAX_DAILY_LOOKBACK_DAYS = 10;
const MAX_MONTHLY_LOOKBACK = 3;

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIso(d: string): boolean {
  if (!ISO_RE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

function addDays(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

function prevMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function formatTrDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return d ? `${d}.${m}.${y}` : `${m}.${y}`;
}

const MONTH_NAMES = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// ---- Günlük veri (Dolar, Euro, gram altın) ----
const DAILY_DATES = DK_DAILY.map((r) => r[0]);
const DAILY_FIELD = { USD: 1, EUR: 2, GOLD: 3 } as const;

/** Tarihten geriye doğru o alanın dolu olduğu ilk iş gününü bulur. */
function dailyValue(field: keyof typeof DAILY_FIELD, date: string): { value: number; date: string } | null {
  // ikili arama: date'e eşit ya da küçük son indeks
  let lo = 0;
  let hi = DAILY_DATES.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (DAILY_DATES[mid] <= date) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const limit = addDays(date, -MAX_DAILY_LOOKBACK_DAYS);
  for (let i = idx; i >= 0 && DK_DAILY[i][0] >= limit; i--) {
    const v = DK_DAILY[i][DAILY_FIELD[field]];
    if (typeof v === "number" && v > 0) return { value: v, date: DK_DAILY[i][0] };
  }
  return null;
}

// ---- Aylık veri (TÜFE, Yİ-ÜFE, 1995 öncesi gram altın) ----
const MONTHLY = new Map(DK_MONTHLY.map((r) => [r[0], r]));
const MONTHLY_FIELD = { GOLD: 3, CPI: 4, PPI: 5 } as const;

function monthlyValue(field: keyof typeof MONTHLY_FIELD, ym: string): number | null {
  const row = MONTHLY.get(ym);
  const v = row?.[MONTHLY_FIELD[field]];
  return typeof v === "number" && v > 0 ? v : null;
}

/** Dava tarihi için: ay yayımlanmamışsa açıklanmış son aya gider. */
function monthlyValueWithFallback(
  field: keyof typeof MONTHLY_FIELD,
  ym: string
): { value: number; month: string; fellBack: boolean } | null {
  let cur = ym;
  for (let i = 0; i <= MAX_MONTHLY_LOOKBACK; i++) {
    const v = monthlyValue(field, cur);
    if (v !== null) return { value: v, month: cur, fellBack: i > 0 };
    cur = prevMonth(cur);
  }
  return null;
}

// ---- Net asgari ücret ----
function minWageValue(date: string): { value: number; from: string } | null {
  for (const [start, end, value] of DK_MIN_WAGE) {
    if (date >= start && date <= end) return { value, from: start };
  }
  return null;
}

// ---- En düşük memur maaşı ----
function halfYearOf(date: string): { start: string; end: string } {
  const y = date.slice(0, 4);
  const m = Number(date.slice(5, 7));
  return m <= 6 ? { start: `${y}-01`, end: `${y}-06` } : { start: `${y}-07`, end: `${y}-12` };
}

const STATUS_RANK = (s: string) => (s.startsWith("Gerçekleşen") && !s.includes("kontrol") ? 0 : 1);

function seriesRows(series: CivilServantSeries): CivilServantRow[] {
  return DK_CIVIL_SERVANT.filter((r) => r.seri === series).sort((a, b) =>
    a.ay === b.ay ? STATUS_RANK(a.durum) - STATUS_RANK(b.durum) : a.ay.localeCompare(b.ay)
  );
}
const SERIES_CACHE: Record<CivilServantSeries, CivilServantRow[]> = { A: seriesRows("A"), B: seriesRows("B") };

/**
 * Ödeme tarihinin bulunduğu altı aylık dönemdeki (Ocak–Haziran / Temmuz–Aralık) rakamı bulur.
 * Önce o tarihten önce başlayan en son rakam, yoksa aynı dönemde daha sonra başlayan rakam alınır.
 * Dönemde hiç rakam yoksa veri eksik sayılır.
 */
function civilServantValue(
  series: CivilServantSeries,
  date: string
): { row: CivilServantRow; note?: string } | null {
  const ym = date.slice(0, 7);
  const hy = halfYearOf(date);
  const rows = SERIES_CACHE[series].filter((r) => r.ay >= hy.start && r.ay <= hy.end);
  if (rows.length === 0) return null;
  const before = rows.filter((r) => r.ay <= ym);
  if (before.length > 0) {
    // aynı ay için birden fazla satır varsa "Gerçekleşen" önce gelir
    const lastMonth = before[before.length - 1].ay;
    const best = before.filter((r) => r.ay === lastMonth).sort((a, b) => STATUS_RANK(a.durum) - STATUS_RANK(b.durum))[0];
    return { row: best };
  }
  const after = rows[0];
  return {
    row: after,
    note: `${monthName(ym)} için rakam bulunmadığından aynı dönemdeki ${monthName(after.ay)} rakamı kullanılmıştır.`,
  };
}

// ---- Doğrulama ----
export function validateDenklestiriciInput(raw: unknown): {
  input: DenklestiriciInput | null;
  errors: DenklestiriciValidationError[];
} {
  const errors: DenklestiriciValidationError[] = [];
  const body = (raw ?? {}) as Partial<DenklestiriciInput>;
  const firstData = DAILY_DATES[0];
  const lastData = DAILY_DATES[DAILY_DATES.length - 1];

  const caseDate = typeof body.caseDate === "string" ? body.caseDate : "";
  if (!isValidIso(caseDate)) errors.push({ field: "caseDate", message: "Dava tarihi girilmelidir." });
  else if (caseDate > lastData)
    errors.push({ field: "caseDate", message: `Dava tarihi en geç ${formatTrDate(lastData)} olabilir (veriler bu tarihe kadar).` });

  const series = body.civilServantSeries;
  if (series !== "A" && series !== "B")
    errors.push({ field: "civilServantSeries", message: "Memur maaşı serisi seçilmelidir." });

  const currency = body.currency ?? "USD";
  if (currency !== "USD" && currency !== "EUR") errors.push({ field: "currency", message: "Döviz olarak Dolar ya da Euro seçilmelidir." });

  const payments = Array.isArray(body.payments) ? body.payments : [];
  if (payments.length === 0) errors.push({ field: "payments", message: "En az bir ödeme girilmelidir." });
  if (payments.length > MAX_PAYMENTS)
    errors.push({ field: "payments", message: `Bir hesapta en fazla ${MAX_PAYMENTS} ödeme girilebilir.` });

  payments.slice(0, MAX_PAYMENTS).forEach((p, i) => {
    const d = typeof p?.date === "string" ? p.date : "";
    const a = typeof p?.amount === "number" ? p.amount : Number.NaN;
    if (!isValidIso(d)) errors.push({ field: `payments.${i}.date`, message: `${i + 1}. ödemenin tarihi girilmelidir.` });
    else if (d < firstData)
      errors.push({ field: `payments.${i}.date`, message: `${i + 1}. ödemenin tarihi ${formatTrDate(firstData)} öncesi olamaz.` });
    else if (isValidIso(caseDate) && d >= caseDate)
      errors.push({ field: `payments.${i}.date`, message: `${i + 1}. ödemenin tarihi dava tarihinden önce olmalıdır.` });
    if (!Number.isFinite(a) || a <= 0)
      errors.push({ field: `payments.${i}.amount`, message: `${i + 1}. ödemenin tutarı sıfırdan büyük olmalıdır.` });
  });

  if (errors.length > 0) return { input: null, errors };
  return {
    input: {
      caseDate,
      civilServantSeries: series as CivilServantSeries,
      currency: currency as CurrencyChoice,
      payments: payments.map((p) => ({ id: typeof p.id === "string" ? p.id : undefined, date: p.date, amount: p.amount })),
    },
    errors,
  };
}

// ---- Hesap ----
function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

interface CaseValues {
  USD: { value: number; date: string } | null;
  EUR: { value: number; date: string } | null;
  GOLD: { value: number; date: string } | null;
  CPI: { value: number; month: string; fellBack: boolean } | null;
  PPI: { value: number; month: string; fellBack: boolean } | null;
  MIN_WAGE: { value: number; from: string } | null;
  CIVIL_SERVANT: { row: CivilServantRow; note?: string } | null;
}

function caseValues(caseDate: string, series: CivilServantSeries): CaseValues {
  const ym = caseDate.slice(0, 7);
  return {
    USD: dailyValue("USD", caseDate),
    EUR: dailyValue("EUR", caseDate),
    GOLD: dailyValue("GOLD", caseDate),
    CPI: monthlyValueWithFallback("CPI", ym),
    PPI: monthlyValueWithFallback("PPI", ym),
    MIN_WAGE: minWageValue(caseDate),
    CIVIL_SERVANT: civilServantValue(series, caseDate),
  };
}

function civilServantStatusNote(row: CivilServantRow): string | undefined {
  if (row.durum.startsWith("Gerçekleşen") && !row.durum.toLowerCase().includes("kontrol")) return undefined;
  return `Kullanılan memur maaşı rakamı "${row.durum}" olarak işaretlidir (${row.kaynak}).`;
}

function calculatePayment(
  p: DenklestiriciPaymentInput,
  cv: CaseValues,
  input: DenklestiriciInput
): PaymentResult {
  const isOldLira = p.date < OLD_LIRA_CUTOFF;
  const amountTl = isOldLira ? p.amount / 1_000_000 : p.amount;
  const ym = p.date.slice(0, 7);
  const notes: string[] = [];
  const indicators: IndicatorResult[] = [];

  const push = (
    key: IndicatorKey,
    pay: { value: number; date: string } | null,
    cas: { value: number; date: string } | null,
    extra?: { excluded?: string; note?: string }
  ) => {
    if (extra?.excluded) {
      indicators.push({
        key,
        label: INDICATOR_LABELS[key],
        status: "EXCLUDED",
        paymentValue: null,
        paymentValueDate: null,
        caseValue: null,
        caseValueDate: null,
        ratio: null,
        note: extra.excluded,
      });
      return;
    }
    if (!pay || !cas) {
      indicators.push({
        key,
        label: INDICATOR_LABELS[key],
        status: "MISSING",
        paymentValue: pay?.value ?? null,
        paymentValueDate: pay?.date ?? null,
        caseValue: cas?.value ?? null,
        caseValueDate: cas?.date ?? null,
        ratio: null,
        note: extra?.note ?? (!pay ? "Ödeme tarihi için veri bulunamadı." : "Dava tarihi için veri bulunamadı."),
      });
      return;
    }
    indicators.push({
      key,
      label: INDICATOR_LABELS[key],
      status: "OK",
      paymentValue: pay.value,
      paymentValueDate: pay.date,
      caseValue: cas.value,
      caseValueDate: cas.date,
      ratio: cas.value / pay.value,
      note: extra?.note,
    });
  };

  // Döviz: seçilen Dolar ya da Euro
  if (input.currency === "USD") push("USD", dailyValue("USD", p.date), cv.USD);
  else if (p.date < EURO_START) push("EUR", null, null, { excluded: "Euro 1999'da kullanılmaya başladığından hesaba girmez." });
  else push("EUR", dailyValue("EUR", p.date), cv.EUR);
  // Gram altın (27.07.1995 öncesi aylık)
  if (p.date < DAILY_GOLD_START) {
    const mv = monthlyValue("GOLD", ym);
    push("GOLD", mv ? { value: mv, date: ym } : null, cv.GOLD, {
      note: "27.07.1995 öncesi günlük altın verisi olmadığından ödeme ayının aylık ortalaması kullanılmıştır.",
    });
  } else push("GOLD", dailyValue("GOLD", p.date), cv.GOLD);
  // TÜFE / Yİ-ÜFE (ödeme ayı endeksi)
  const cpi = monthlyValue("CPI", ym);
  push("CPI", cpi ? { value: cpi, date: ym } : null, cv.CPI ? { value: cv.CPI.value, date: cv.CPI.month } : null);
  const ppi = monthlyValue("PPI", ym);
  push("PPI", ppi ? { value: ppi, date: ym } : null, cv.PPI ? { value: cv.PPI.value, date: cv.PPI.month } : null);
  // Net asgari ücret
  const mw = minWageValue(p.date);
  push(
    "MIN_WAGE",
    mw ? { value: mw.value, date: mw.from } : null,
    cv.MIN_WAGE ? { value: cv.MIN_WAGE.value, date: cv.MIN_WAGE.from } : null
  );
  // En düşük memur maaşı
  const cs = civilServantValue(input.civilServantSeries, p.date);
  const csNotes = [cs?.note, cs ? civilServantStatusNote(cs.row) : undefined].filter(Boolean).join(" ");
  push(
    "CIVIL_SERVANT",
    cs ? { value: cs.row.tutar, date: cs.row.ay } : null,
    cv.CIVIL_SERVANT ? { value: cv.CIVIL_SERVANT.row.tutar, date: cv.CIVIL_SERVANT.row.ay } : null,
    {
      note:
        csNotes ||
        (!cs
          ? `${monthName(ym)} dönemi için seçilen seride (${input.civilServantSeries === "A" ? "aile yardımı dahil" : "aile yardımı hariç"}) memur maaşı rakamı bulunmamaktadır.`
          : undefined),
    }
  );

  const missing = indicators.filter((x) => x.status === "MISSING");
  const used = indicators.filter((x) => x.status === "OK");
  if (missing.length > 0) {
    for (const m of missing) notes.push(`${m.label}: ${m.note ?? "veri bulunamadı"}`);
    return {
      id: p.id,
      date: p.date,
      enteredAmount: p.amount,
      isOldLira,
      amountTl: round(amountTl, 2),
      indicators,
      averageRatio: null,
      updatedValue: null,
      method2: null,
      ok: false,
      notes,
    };
  }
  const avg = used.reduce((s, x) => s + (x.ratio as number), 0) / used.length;
  if (isOldLira) notes.push(`Ödeme eski lira ile girildi: ${p.amount.toLocaleString("tr-TR")} eski TL = ${round(amountTl, 2).toLocaleString("tr-TR")} TL.`);
  for (const x of used) if (x.note) notes.push(`${x.label}: ${x.note}`);
  return {
    id: p.id,
    date: p.date,
    enteredAmount: p.amount,
    isOldLira,
    amountTl: round(amountTl, 2),
    indicators,
    averageRatio: avg,
    updatedValue: round(amountTl * avg, 2),
    method2: calculateMethod2(amountTl, indicators),
    ok: true,
    notes,
  };
}

function calculateMethod2(amountTl: number, indicators: IndicatorResult[]): Method2Result {
  const byKey = new Map(indicators.map((i) => [i.key, i]));
  const items: Method2Item[] = [];
  const cpi = byKey.get("CPI");
  const ppi = byKey.get("PPI");
  if (cpi?.status === "OK" && ppi?.status === "OK") {
    const cpiPct = round(((cpi.ratio as number) - 1) * 100, 2);
    const ppiPct = round(((ppi.ratio as number) - 1) * 100, 2);
    const avgPct = round((cpiPct + ppiPct) / 2, 2);
    items.push({
      key: "CPI_PPI",
      label: "TÜFE ve Yİ-ÜFE ortalaması",
      paymentValue: null,
      paymentValueDate: cpi.paymentValueDate,
      caseValue: null,
      caseValueDate: cpi.caseValueDate,
      quantity: null,
      cpiChangePercent: cpiPct,
      ppiChangePercent: ppiPct,
      averageChangePercent: avgPct,
      valueTl: round(amountTl * (1 + avgPct / 100), 2),
    });
  }
  for (const key of ["USD", "EUR", "GOLD", "MIN_WAGE", "CIVIL_SERVANT"] as const) {
    const ind = byKey.get(key);
    if (!ind || ind.status !== "OK" || !ind.paymentValue || !ind.caseValue) continue;
    const qty = round(amountTl / ind.paymentValue, 2);
    // Döviz ve altında rapor usulü: yuvarlanmış miktar × dava tarihindeki değer.
    // Ücretlerde: tutar ÷ ödeme tarihindeki ücret × dava tarihindeki ücret (ara yuvarlama yok).
    const isWage = key === "MIN_WAGE" || key === "CIVIL_SERVANT";
    const valueTl = isWage ? round((amountTl / ind.paymentValue) * ind.caseValue, 2) : round(qty * ind.caseValue, 2);
    items.push({
      key,
      label: ind.label,
      paymentValue: ind.paymentValue,
      paymentValueDate: ind.paymentValueDate,
      caseValue: ind.caseValue,
      caseValueDate: ind.caseValueDate,
      quantity: qty,
      valueTl,
    });
  }
  const totalTl = round(items.reduce((s, x) => s + x.valueTl, 0), 2);
  return { items, totalTl, averageValue: items.length ? round(totalTl / items.length, 2) : 0 };
}

export function calculateDenklestirici(input: DenklestiriciInput): DenklestiriciResult {
  const cv = caseValues(input.caseDate, input.civilServantSeries);
  const notes: string[] = [];
  if (cv.CPI?.fellBack)
    notes.push(`${monthName(input.caseDate.slice(0, 7))} TÜFE endeksi yayımlanmadığından ${monthName(cv.CPI.month)} endeksi kullanılmıştır.`);
  if (cv.PPI?.fellBack)
    notes.push(`${monthName(input.caseDate.slice(0, 7))} Yİ-ÜFE endeksi yayımlanmadığından ${monthName(cv.PPI.month)} endeksi kullanılmıştır.`);
  if (cv.CIVIL_SERVANT?.note) notes.push(`Dava tarihi: ${cv.CIVIL_SERVANT.note}`);
  if (cv.CIVIL_SERVANT) {
    const s = civilServantStatusNote(cv.CIVIL_SERVANT.row);
    if (s) notes.push(`Dava tarihi: ${s}`);
  }

  const payments = [...input.payments]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => calculatePayment(p, cv, input));
  const totalPaidTl = round(payments.reduce((s, p) => s + p.amountTl, 0), 2);
  const allOk = payments.every((p) => p.ok);
  const totalUpdatedValue = allOk ? round(payments.reduce((s, p) => s + (p.updatedValue ?? 0), 0), 2) : null;
  const totalUpdatedValueMethod2 = allOk
    ? round(payments.reduce((s, p) => s + (p.method2?.averageValue ?? 0), 0), 2)
    : null;
  if (!allOk) notes.push("Bazı ödemeler için veri eksik olduğundan toplam güncel değer hesaplanamadı.");

  return {
    caseDate: input.caseDate,
    civilServantSeries: input.civilServantSeries,
    currency: input.currency,
    payments,
    totalPaidTl,
    totalUpdatedValue,
    totalUpdatedValueMethod2,
    notes,
  };
}
