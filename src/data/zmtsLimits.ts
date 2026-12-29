/**
 * Zorunlu Mali Trafik Sigortası (ZMTS) asgari teminatı — kişi başı sağlık gideri / sakatlanma ve ölüm.
 * Kaynak: SEDDK (eski Hazine) tarife yönetmelikleri, Resmî Gazete. Otomobil / insan taşıma grubu.
 * Her satır, yürürlük tarihinden bir sonraki satıra kadar geçerlidir.
 */
export const ZMTS_PERSON_LIMITS: { from: string; amount: number }[] = [
  { from: "2008-01-01", amount: 100_000 },
  { from: "2008-07-01", amount: 125_000 },
  { from: "2009-01-01", amount: 150_000 },
  { from: "2010-03-01", amount: 175_000 },
  { from: "2011-01-01", amount: 200_000 },
  { from: "2012-01-01", amount: 225_000 },
  { from: "2013-01-01", amount: 250_000 },
  { from: "2014-01-01", amount: 268_000 },
  { from: "2015-01-01", amount: 290_000 },
  { from: "2016-01-01", amount: 310_000 },
  { from: "2017-01-01", amount: 330_000 },
  { from: "2018-01-01", amount: 360_000 },
  { from: "2019-07-01", amount: 390_000 },
  { from: "2020-01-01", amount: 410_000 },
  { from: "2021-01-01", amount: 430_000 },
  { from: "2022-01-01", amount: 500_000 },
  { from: "2022-07-01", amount: 1_000_000 },
  { from: "2023-01-01", amount: 1_200_000 },
  { from: "2024-01-01", amount: 1_800_000 },
  { from: "2025-01-01", amount: 2_700_000 },
  { from: "2026-01-01", amount: 3_600_000 },
  { from: "2027-01-01", amount: 5_000_000 }, // 15.12.2026 tarihli, 33461 sayılı RG, Tablo 21
];

/** Verilen tarihte geçerli kişi başı limit; tarih tablodan önceyse ya da geçersizse null. */
export function zmtsPersonLimitAt(date: string | undefined | null): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  let found: number | null = null;
  for (const row of ZMTS_PERSON_LIMITS) {
    if (row.from <= date) found = row.amount;
    else break;
  }
  return found;
}
