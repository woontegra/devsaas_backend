/** Varsayımsal aile olayları — tek merkezden yönetilir */
export const SUPPORT_PERIOD_ASSUMPTIONS = {
  /** Askerlik sonrası evlilik öncesi bekleme (yıl) */
  postMilitaryWaitYears: 2,
  /** Muhtemel evlilikten 1. farazi çocuğa (yıl) */
  firstProbableChildAfterMarriageYears: 2,
  /** 1. farazi çocuktan 2. farazi çocuğa (yıl) */
  secondProbableChildAfterFirstYears: 2,
  /** Farazi çocuk destek çıkış yaşı */
  probableChildSupportExitAge: 20,
  /** Gerçek erkek çocuk destek çıkış yaşı */
  realMaleChildSupportExitAge: 18,
  /** Gerçek kız çocuk destek çıkış yaşı */
  realFemaleChildSupportExitAge: 22,
  /** Tek kalan ebeveyn destek oranı tavanı */
  singleParentMaxRate: 0.25,
  /** Pay birimleri */
  units: {
    deceased: 2,
    spouse: 2,
    child: 1,
    parent: 1,
  },
} as const;

export const PROBABLE_SPOUSE_KEY = "PROBABLE_SPOUSE";
export const PROBABLE_CHILD_1_KEY = "PROBABLE_CHILD_1";
export const PROBABLE_CHILD_2_KEY = "PROBABLE_CHILD_2";
/** Eş çıktıktan sonraki muhtemel evlilikten farazi çocuklar */
export const PROBABLE_CHILD_R1_KEY = "PROBABLE_CHILD_R1";
export const PROBABLE_CHILD_R2_KEY = "PROBABLE_CHILD_R2";

/** Farazi çocuk sütun / satır adı */
export function probableChildLabel(key: string): string {
  if (key === PROBABLE_CHILD_R1_KEY) return "FARAZİ ÇOCUK (YENİ EVLİLİK) 1";
  if (key === PROBABLE_CHILD_R2_KEY) return "FARAZİ ÇOCUK (YENİ EVLİLİK) 2";
  return key === PROBABLE_CHILD_1_KEY ? "FARAZİ ÇOCUK 1" : "FARAZİ ÇOCUK 2";
}
export const DECEASED_KEY = "deceased";
