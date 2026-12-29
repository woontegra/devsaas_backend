/**
 * Brüt asgari ücret (16 yaş üstü, aylık TL) — bakıcı gideri bu tabloyla hesaplanır.
 * Kaynak: ÇSGB "Asgari Ücretin Net Hesabı ve İşverene Maliyeti" tablosu (2008–2025)
 * ve ÇSGB 23.12.2025 duyurusu / 26.12.2025 tarihli Resmî Gazete (2026: 33.030,00 TL),
 * ÇSGB Çalışma Genel Müdürlüğü 01.01.2027–31.12.2027 tablosu (2027: brüt 42.966,00 / net 36.521,10 TL).
 * Dönemler net asgari ücret tablosuyla aynı tarihlerde değişir.
 * Yönetim panelindeki "Brüt-net" yılları (brüt asgari ücret) bu tablonun üstüne yazılır.
 */
export interface GrossMinWagePeriod {
  startDate: string;
  endDate: string;
  grossAmount: number;
}

export const GROSS_MIN_WAGE_PERIODS: GrossMinWagePeriod[] = [
  { startDate: "2008-01-01", endDate: "2008-06-30", grossAmount: 608.4 },
  { startDate: "2008-07-01", endDate: "2008-12-31", grossAmount: 638.7 },
  { startDate: "2009-01-01", endDate: "2009-06-30", grossAmount: 666.0 },
  { startDate: "2009-07-01", endDate: "2009-12-31", grossAmount: 693.0 },
  { startDate: "2010-01-01", endDate: "2010-06-30", grossAmount: 729.0 },
  { startDate: "2010-07-01", endDate: "2010-12-31", grossAmount: 760.5 },
  { startDate: "2011-01-01", endDate: "2011-06-30", grossAmount: 796.5 },
  { startDate: "2011-07-01", endDate: "2011-12-31", grossAmount: 837.0 },
  { startDate: "2012-01-01", endDate: "2012-06-30", grossAmount: 886.5 },
  { startDate: "2012-07-01", endDate: "2012-12-31", grossAmount: 940.5 },
  { startDate: "2013-01-01", endDate: "2013-06-30", grossAmount: 978.6 },
  { startDate: "2013-07-01", endDate: "2013-12-31", grossAmount: 1021.5 },
  { startDate: "2014-01-01", endDate: "2014-06-30", grossAmount: 1071.0 },
  { startDate: "2014-07-01", endDate: "2014-12-31", grossAmount: 1134.0 },
  { startDate: "2015-01-01", endDate: "2015-06-30", grossAmount: 1201.5 },
  { startDate: "2015-07-01", endDate: "2015-12-31", grossAmount: 1273.5 },
  { startDate: "2016-01-01", endDate: "2016-12-31", grossAmount: 1647.0 },
  { startDate: "2017-01-01", endDate: "2017-12-31", grossAmount: 1777.5 },
  { startDate: "2018-01-01", endDate: "2018-12-31", grossAmount: 2029.5 },
  { startDate: "2019-01-01", endDate: "2019-12-31", grossAmount: 2558.4 },
  { startDate: "2020-01-01", endDate: "2020-12-31", grossAmount: 2943.0 },
  { startDate: "2021-01-01", endDate: "2021-12-31", grossAmount: 3577.5 },
  { startDate: "2022-01-01", endDate: "2022-06-30", grossAmount: 5004.0 },
  { startDate: "2022-07-01", endDate: "2022-12-31", grossAmount: 6471.0 },
  { startDate: "2023-01-01", endDate: "2023-06-30", grossAmount: 10008.0 },
  { startDate: "2023-07-01", endDate: "2023-12-31", grossAmount: 13414.5 },
  { startDate: "2024-01-01", endDate: "2024-12-31", grossAmount: 20002.5 },
  { startDate: "2025-01-01", endDate: "2025-12-31", grossAmount: 26005.5 },
  { startDate: "2026-01-01", endDate: "2026-12-31", grossAmount: 33030.0 },
  { startDate: "2027-01-01", endDate: "2027-12-31", grossAmount: 42966.0 },
];

const BASE_GROSS: GrossMinWagePeriod[] = GROSS_MIN_WAGE_PERIODS.map((p) => ({ ...p }));

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Panelden girilen yılların brüt asgari ücretlerini tabloya işler (aynı dönem varsa onun yerine geçer). */
export function applyGrossMinWageYears(
  rows: Array<{ year: number; periods: Array<{ fromMonth: number; toMonth: number; minWageGross: number }> }>
): void {
  const extra: GrossMinWagePeriod[] = [];
  for (const r of rows) {
    for (const p of r.periods) {
      if (!(p.minWageGross > 0)) continue;
      extra.push({
        startDate: `${r.year}-${pad(p.fromMonth)}-01`,
        endDate: `${r.year}-${pad(p.toMonth)}-${pad(lastDay(r.year, p.toMonth))}`,
        grossAmount: p.minWageGross,
      });
    }
  }
  const list = BASE_GROSS.filter((b) => !extra.some((e) => e.startDate <= b.endDate && e.endDate >= b.startDate)).map((p) => ({ ...p }));
  list.push(...extra);
  list.sort((a, b) => a.startDate.localeCompare(b.startDate));
  GROSS_MIN_WAGE_PERIODS.splice(0, GROSS_MIN_WAGE_PERIODS.length, ...list);
}

export function getGrossMinWageForDate(dateStr: string): number | null {
  if (!dateStr) return null;
  for (const p of GROSS_MIN_WAGE_PERIODS) {
    if (dateStr >= p.startDate && dateStr <= p.endDate) return p.grossAmount;
  }
  return null;
}
