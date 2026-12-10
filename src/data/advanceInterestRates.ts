/**
 * TCMB avans işlemlerinde uygulanan faiz oranları (avans / ticari faiz).
 * Kaynak: TCMB "Reeskont ve Avans Faiz Oranları" tablosu (tcmb.gov.tr), "Avans İşlemlerinde Uygulanan
 * Faiz Oranı (%)" sütunu; yürürlük tarihleriyle. 10.12.2026 itibarıyla son değişiklik 20.12.2025.
 * Her dönem bir sonrakinin başlangıcından bir gün önce biter.
 */
import type { LegalInterestRatePeriod } from "./legalInterestRates.js";

const ROWS: Array<[string, number]> = [
  ["2002-05-17", 64],
  ["2003-06-14", 57],
  ["2003-10-08", 48],
  ["2004-06-15", 42],
  ["2005-01-13", 35],
  ["2005-05-25", 30],
  ["2005-12-20", 25],
  ["2006-12-20", 29],
  ["2007-12-28", 27],
  ["2009-04-09", 20],
  ["2009-06-12", 19],
  ["2009-12-22", 16],
  ["2010-12-30", 15],
  ["2011-12-29", 17.75],
  ["2012-06-19", 16.5],
  ["2012-12-20", 13.75],
  ["2013-06-21", 11],
  ["2013-12-27", 11.75],
  ["2014-12-14", 10.5],
  ["2016-12-31", 9.75],
  ["2018-06-29", 19.5],
  ["2019-10-11", 18.25],
  ["2019-12-21", 13.75],
  ["2020-06-13", 10],
  ["2020-12-19", 16.75],
  ["2021-12-31", 15.75],
  ["2022-12-31", 10.75],
  ["2023-06-24", 16.75],
  ["2023-09-01", 26.75],
  ["2023-09-28", 31.75],
  ["2023-11-01", 36.75],
  ["2023-12-01", 41.75],
  ["2023-12-23", 44.25],
  ["2024-04-01", 51.75],
  ["2024-12-28", 49.25],
  ["2025-03-08", 44.25],
  ["2025-09-17", 42.25],
  ["2025-12-20", 39.75],
];

function dayBefore(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`) - 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export const ADVANCE_INTEREST_RATE_PERIODS: LegalInterestRatePeriod[] = ROWS.map(([startDate, rate], i) => ({
  startDate,
  endDate: ROWS[i + 1] ? dayBefore(ROWS[i + 1][0]) : null,
  annualRatePercent: rate,
}));
