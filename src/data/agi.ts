/**
 * Asgari geçim indirimi (AGİ) tutarları, 2010–2021 (AGİ 01.01.2022'de kaldırıldı).
 *
 * Kaynak ve kurallar:
 * - AGİ = yıl başındaki (Ocak) brüt asgari ücret × oran × %15, aylık; kuruş yuvarlanır (ÇSGB tablolarıyla aynı).
 *   Yıl içindeki asgari ücret artışı AGİ'yi değiştirmez.
 * - Oranlar: kendisi %50; çalışmayan eş %10; ilk iki çocuk %7,5'er; 3. çocuk %5 (01.05.2015'ten itibaren %10);
 *   sonraki çocuklar %5; üst sınır %85.
 * - spouseWorking[i]: bekâr veya eşi çalışan, i çocuklu (dizinin son elemanı üst sınır).
 *   spouseNotWorking[i]: evli eşi çalışmayan, i çocuklu.
 * - ÇSGB 2010–2021 tablolarındaki bekâr AGİ'leri ve GİB 2010, 2015–2019 rehber tabloları ile karşılaştırılmıştır.
 */
export interface AgiPeriod {
  startDate: string;
  endDate: string;
  spouseWorking: number[];
  spouseNotWorking: number[];
}

export const AGI_PERIODS: AgiPeriod[] = [
  { startDate: "2010-01-01", endDate: "2010-12-31", spouseWorking: [54.68, 62.88, 71.08, 76.55, 82.01, 87.48, 92.95], spouseNotWorking: [65.61, 73.81, 82.01, 87.48, 92.95] },
  { startDate: "2011-01-01", endDate: "2011-12-31", spouseWorking: [59.74, 68.70, 77.66, 83.63, 89.61, 95.58, 101.55], spouseNotWorking: [71.69, 80.65, 89.61, 95.58, 101.55] },
  { startDate: "2012-01-01", endDate: "2012-12-31", spouseWorking: [66.49, 76.46, 86.43, 93.08, 99.73, 106.38, 113.03], spouseNotWorking: [79.79, 89.76, 99.73, 106.38, 113.03] },
  { startDate: "2013-01-01", endDate: "2013-12-31", spouseWorking: [73.40, 84.40, 95.41, 102.75, 110.09, 117.43, 124.77], spouseNotWorking: [88.07, 99.08, 110.09, 117.43, 124.77] },
  { startDate: "2014-01-01", endDate: "2014-12-31", spouseWorking: [80.33, 92.37, 104.42, 112.46, 120.49, 128.52, 136.55], spouseNotWorking: [96.39, 108.44, 120.49, 128.52, 136.55] },
  { startDate: "2015-01-01", endDate: "2015-04-30", spouseWorking: [90.11, 103.63, 117.15, 126.16, 135.17, 144.18, 153.19], spouseNotWorking: [108.14, 121.65, 135.17, 144.18, 153.19] },
  { startDate: "2015-05-01", endDate: "2015-12-31", spouseWorking: [90.11, 103.63, 117.15, 135.17, 144.18, 153.19], spouseNotWorking: [108.14, 121.65, 135.17, 153.19] },
  { startDate: "2016-01-01", endDate: "2016-12-31", spouseWorking: [123.53, 142.05, 160.58, 185.29, 197.64, 209.99], spouseNotWorking: [148.23, 166.76, 185.29, 209.99] },
  { startDate: "2017-01-01", endDate: "2017-12-31", spouseWorking: [133.31, 153.31, 173.31, 199.97, 213.30, 226.63], spouseNotWorking: [159.98, 179.97, 199.97, 226.63] },
  { startDate: "2018-01-01", endDate: "2018-12-31", spouseWorking: [152.21, 175.04, 197.88, 228.32, 243.54, 258.76], spouseNotWorking: [182.66, 205.49, 228.32, 258.76] },
  { startDate: "2019-01-01", endDate: "2019-12-31", spouseWorking: [191.88, 220.66, 249.44, 287.82, 307.01, 326.20], spouseNotWorking: [230.26, 259.04, 287.82, 326.20] },
  { startDate: "2020-01-01", endDate: "2020-12-31", spouseWorking: [220.73, 253.83, 286.94, 331.09, 353.16, 375.23], spouseNotWorking: [264.87, 297.98, 331.09, 375.23] },
  { startDate: "2021-01-01", endDate: "2021-12-31", spouseWorking: [268.31, 308.56, 348.81, 402.47, 429.30, 456.13], spouseNotWorking: [321.98, 362.22, 402.47, 456.13] },
];

/** AGİ'nin uygulandığı son gün. */
export const AGI_LAST_DATE = "2021-12-31";

/** NO_AGI: AGİ eklenmez (ev hanımı / hiç çalışmayan) — 31.12.2021 ve öncesi AGİ hariç net asgari ücret. */
export type AgiMaritalStatus = "SINGLE" | "MARRIED_SPOUSE_WORKING" | "MARRIED_SPOUSE_NOT_WORKING" | "NO_AGI";

export interface AgiFamily {
  maritalStatus: AgiMaritalStatus;
  childCount: number;
}

function periodFor(date: string): AgiPeriod | null {
  return AGI_PERIODS.find((p) => date >= p.startDate && date <= p.endDate) ?? null;
}

/** Verilen tarihteki AGİ. Aile durumu yoksa bekâr AGİ'si. 2022 ve sonrası için 0. */
export function agiForDate(date: string, family?: AgiFamily | null): number {
  const p = periodFor(date);
  if (!p) return 0;
  if (family?.maritalStatus === "NO_AGI") return 0;
  const kids = Math.max(0, Math.floor(family?.childCount ?? 0));
  const list = family?.maritalStatus === "MARRIED_SPOUSE_NOT_WORKING" ? p.spouseNotWorking : p.spouseWorking;
  const idx = family ? Math.min(kids, list.length - 1) : 0;
  return list[idx] ?? 0;
}

/** Bekâr AGİ'si (net asgari ücret tablosundaki AGİ). */
export function singleAgiForDate(date: string): number {
  const p = periodFor(date);
  return p ? p.spouseWorking[0] ?? 0 : 0;
}

/** AGİ tutarı 01.05.2015'te değişiyorsa (3+ çocuk) bu tarih dönem sınırıdır. */
export function agiBoundaryDates(start: string, end: string, family?: AgiFamily | null): string[] {
  const b = "2015-05-01";
  if (!(b > start && b <= end)) return [];
  return agiForDate("2015-04-30", family) !== agiForDate(b, family) ? [b] : [];
}
