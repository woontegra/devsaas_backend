import type { IncomeDetail } from "../incomeCore.js";
/** TRAFFIC_DEATH parasal destekten yoksun kalma sonucu — injury result modelinden ayrı */

export interface TrafficDeathResolvedIncome {
  incomeMode: string;
  monthlyNetAtEvent: number;
  monthlyNetAtCalculation: number;
  dailyNetAtCalculation: number;
  coefficient: number;
  eventDateMinWage: number | null;
}

export interface TrafficDeathProcessedClaimantRow {
  startDate: string;
  endDate: string;
  dayCount: number;
  monthlyNetIncome: number;
  dailyNetIncome: number;
  periodIncome: number;
  claimantId: string;
  claimantName: string;
  claimantStatus: "PLAINTIFF" | "OUT_OF_CASE" | "SYNTHETIC" | null;
  relationLabel: string;
  shareFraction: string;
  sharePercentage: number;
  supportRate: number;
  periodDamage: number;
  periodKind: "processed_support";
  /** Müteveffanın aktif/pasif dönemi (pasifte gelir net asgari ücrettir). */
  phase?: "ACTIVE" | "PASSIVE";
  /** Gelirin bileşenleri: asgari ücret, katsayı, AGİ, pasif dönem */
  incomeDetail?: IncomeDetail;
}

export interface TrafficDeathFutureClaimantRow {
  startDate: string;
  endDate: string;
  dayCount: number;
  monthlyNetIncome: number;
  dailyNetIncome: number;
  kn: number;
  discountFactor: number;
  increasedIncome: number;
  discountedIncome: number;
  claimantId: string;
  claimantName: string;
  claimantStatus: "PLAINTIFF" | "OUT_OF_CASE" | "SYNTHETIC" | null;
  relationLabel: string;
  shareFraction: string;
  sharePercentage: number;
  periodDamage: number;
  periodKind: "future_support";
  periodIndex: number;
  /** Müteveffanın aktif/pasif dönemi (pasifte gelir net asgari ücrettir). */
  phase?: "ACTIVE" | "PASSIVE";
  /** Gelirin bileşenleri: asgari ücret, katsayı, AGİ, pasif dönem */
  incomeDetail?: IncomeDetail;
}

export interface TrafficDeathClaimantLoss {
  claimantId: string;
  claimantName: string;
  relationLabel: string;
  claimantStatus: "PLAINTIFF" | "OUT_OF_CASE" | "SYNTHETIC" | null;
  processedLoss: number;
  futureLoss: number;
  totalLoss: number;
  /** Bu satıra uygulanan müteveffa kusur oranı. Eski kayıtlarda yoktur. */
  deceasedFaultRate?: number;
  /** Bu satıra ayrıca uygulanan kusurlu hak sahibinin kendi kusur oranı. Yoksa boş. */
  claimantOwnFaultRate?: number;
  /** (totalLoss − yetiştirme gideri) üzerine kusur bir kez uygulandıktan sonra kalan zarar. */
  lossAfterDeceasedFault?: number;
  /** Yalnız eş satırında kusur sonrası tutara uygulanan nihai evlenme ihtimali oranı. */
  marriageProbabilityRate?: number;
  marriageProbabilityApplied?: boolean;
  /** Evlenme ihtimali indirimi sonrası kalan zarar. Eş dışında kusur sonrası tutarla aynıdır. */
  lossAfterMarriageProbability?: number;
  /** Yalnız anne/baba satırında: kusur indiriminden ÖNCE toplam zarardan düşülen yetiştirme gideri. */
  educationExpenseDeductionAmount?: number;
  /** Geriye uyum: artık evlenme ihtimali sonrası tutarla aynıdır (yetiştirme gideri kusurdan önce düşülür). */
  lossAfterEducationExpense?: number;
  /** ZMTS ana para + ödeme tarihinden hesap tarihine yasal faiz. */
  updatedZmtsPaymentAmount?: number;
  /** Kasko ana para + ödeme tarihinden hesap tarihine yasal faiz. */
  updatedCascoPaymentAmount?: number;
  /** İş kazası sigortası ödemelerinin güncellenmiş toplamı */
  updatedWorkPaymentAmount?: number;
  /** Bu hak sahibine bağlanan peşin sermaye değeri (brüt). */
  capitalValueAmount?: number;
  /** Bu PSD'nin SGK'ca kusur uygulanmış (olduğu gibi düşülen) kısmı. */
  capitalValueFaultApplied?: number;
  /** PSD'nin müteveffa kusuru düşüldükten sonra bu kişinin zararından mahsup edilen kısmı. */
  capitalValueDeduction?: number;
  /** PSD mahsubu sonrası kalan zarar (0'ın altına inmez). */
  lossAfterCapitalValue?: number;
  /** Evlenme sonrası zarardan ZMTS ve Kasko güncel ödemeleri düşüldükten sonra kalan. 0'ın altına inmez. */
  lossAfterInsurancePayments?: number;
  zmtsPaymentDetails?: ClaimantUpdatedPaymentDetail[];
  cascoPaymentDetails?: ClaimantUpdatedPaymentDetail[];
  workPaymentDetails?: ClaimantUpdatedPaymentDetail[];
}

/** Garame: poliçe limitinin hak sahiplerinin tazminat oranına göre paylaştırılması. */
export interface TrafficDeathGarameResponsibilityShareRow {
  claimantId: string;
  claimantName: string;
  relationLabel: string;
  claimantStatus: "PLAINTIFF" | "OUT_OF_CASE" | "SYNTHETIC" | null;
  /** Garame matrahı: kusur, yetiştirme gideri, evlenme ihtimali ve SGK sonrası; sigorta ödemelerinden önce. */
  compensation: number;
  /** compensation / totalCompensation */
  garameRatio: number;
  /** Sigortanın bu kişiye karşı sorumlu olduğu tutar. */
  insurerShare: number;
  /** Bu sigortanın kişiye yaptığı ödemelerin güncellenmiş toplamı. */
  paidAmount: number;
  /** insurerShare − paidAmount (en az 0). */
  claimableFromInsurer: number;
  /** Eski sürüm alanı: insurerShare ile aynı. */
  responsibilityShare: number;
}

export interface TrafficDeathGarameResponsibilityGroup {
  personLimit: number;
  totalCompensation: number;
  /** Toplam tazminat limiti aşıyor mu (aşmıyorsa sigorta zararın tamamından sorumlu). */
  limitExceeded: boolean;
  insurerInCase: boolean;
  shares: TrafficDeathGarameResponsibilityShareRow[];
}

/** null = o sigorta türünde garame kapalı / bölüm gösterilmez. */
export interface TrafficDeathGarameResponsibilityShares {
  zmts: TrafficDeathGarameResponsibilityGroup | null;
  casco: TrafficDeathGarameResponsibilityGroup | null;
  /** İş kazası sigortası garamesi (eski sonuçlarda yoktur) */
  work?: TrafficDeathGarameResponsibilityGroup | null;
}

/** Eğitim / yetiştirme gideri — ebeveyn (anne/baba) satırı. */
export interface TrafficDeathEducationExpenseParent {
  claimantId: string;
  claimantName: string;
  relation: "father" | "mother";
}

/** İşlemiş dönem — tarihsel net asgari ücret satırı. */
export interface TrafficDeathEducationExpensePastPeriod {
  startDate: string;
  endDate: string;
  netMinWage: number;
  dailyWage: number;
  dayCount: number;
  periodExpense: number;
  shareRate: number;
  fatherRearingExpense: number;
  motherRearingExpense: number;
}

/** İşleyecek dönem — %10 artış / %10 iskonto (KN) satırı. */
export interface TrafficDeathEducationExpenseFuturePeriod {
  startDate: string;
  endDate: string;
  dayCount: number;
  /** Hesap tarihindeki yürürlükteki net asgari ücret (baz). */
  netMinWage: number;
  dailyWage: number;
  kn: number;
  discountFactor: number;
  increasedExpense: number;
  discountedExpense: number;
  shareRate: number;
  fatherRearingExpense: number;
  motherRearingExpense: number;
  periodIndex: number;
}

/**
 * Eğitim gideri indirimi breakdown.
 * finalCompensation'a otomatik bağlanmaz; UI/rapor motor çıktısını gösterir.
 */
export interface TrafficDeathEducationExpenseResult {
  status: "READY" | "NO_END_DATE" | "INVALID_RANGE" | "NO_PARENTS" | "NO_MIN_WAGE";
  /** Kaza / olay tarihi. */
  startDate: string | null;
  /** Öğrenimin bitirileceği tarih (okula gitmeyen 18 yaş altı müteveffada 18. doğum günü). */
  endDate: string | null;
  /** Bitiş öğrenim değil 18 yaş (öğrenim görmüyor / mezun, kaza tarihinde 18 yaşından küçük). */
  endIsAge18?: boolean;
  calculationDate: string | null;
  shareRate: number;
  father: TrafficDeathEducationExpenseParent | null;
  mother: TrafficDeathEducationExpenseParent | null;
  pastPeriods: TrafficDeathEducationExpensePastPeriod[];
  futurePeriods: TrafficDeathEducationExpenseFuturePeriod[];
  /** İşleyecek dönem baz net asgari ücret (hesap tarihi). */
  futureBaseNetMinWage: number | null;
  fatherPastTotal: number;
  fatherFutureTotal: number;
  fatherTotal: number;
  motherPastTotal: number;
  motherFutureTotal: number;
  motherTotal: number;
  pastPeriodExpenseTotal: number;
  futurePeriodExpenseTotal: number;
  periodExpenseTotal: number;
}

export interface ClaimantPaymentInterestSegment {
  startDate: string;
  endDate: string;
  annualRatePercent: number;
  calendarDayCount: number;
  interestAmount: number;
}

export interface ClaimantUpdatedPaymentDetail {
  principal: number;
  paymentDate: string;
  calculationDate: string;
  legalInterestAmount: number;
  updatedAmount: number;
  interestSegments?: ClaimantPaymentInterestSegment[];
}

export interface TrafficDeathExpenseTotals {
  /** Kusur sonrası hesaba dahil tedavi gideri. */
  preDeathTreatment: number;
  /** Kusur sonrası hesaba dahil cenaze gideri. */
  funeralCost: number;
  /** Eski nakil alanı; migrate sonrası her zaman 0. */
  transportCost: number;
  /** Kusur sonrası hesaba dahil ek ölüm öncesi gider toplamı. */
  otherExpenses: number;
  /** Kusur sonrası gider toplamı (finalCompensation’a eklenen). */
  total: number;
  grossPreDeathTreatment?: number;
  grossFuneralCost?: number;
  /** SGK karşıladığı için hesaba girmeyen tedavi/diğer giderler (brüt) */
  sgkCoveredExpenses?: Array<{ name: string; amount: number }>;
  /** Kusur sonrası, cenaze ödeneği düşülmeden önceki cenaze gideri */
  funeralCostAfterFault?: number;
  /** SGK cenaze ödeneği (brüt) ve cenaze giderinden düşülen kısmı */
  funeralAidAmount?: number;
  funeralAidDeduction?: number;
  funeralAidInfo?: import("../psdRule.js").FuneralAidInfo;
  funeralAidRule?: import("../psdRule.js").PsdRuleResult;
  grossOtherExpenses?: number;
  grossTotal?: number;
}

export interface TrafficDeathCalculationResult {
  calculationType: "TRAFFIC_DEATH";
  resolvedIncome: TrafficDeathResolvedIncome;
  dailyNetIncome: number;
  personLives: unknown[];
  /** Pasif dönem başlangıç yaşı ve tarihi (yalnız gösterim). */
  passivePhaseAge?: number;
  /** İşleyecek dönem artış/iskonto oranı (SGK rücu ölümde 5, diğerlerinde 10). */
  increaseRatePercent?: number;
  passivePhaseStartDate?: string | null;
  shareRatioPeriods: Array<{
    startDate: string;
    endDate: string;
    label?: string;
    note?: string;
    periodType?: "PAST" | "FUTURE";
    shares: Record<string, string>;
    percentages: Record<string, string>;
    /** Bu dönemde yüzdeler kesirlerden farklı */
    fractionDiffers?: boolean;
  }>;
  columnKeys: Array<{ key: string; header: string; subLabel?: string; synthetic?: boolean }>;
  supportPeriods: unknown[];
  processedPeriods: TrafficDeathProcessedClaimantRow[];
  futurePeriods: TrafficDeathFutureClaimantRow[];
  claimantLosses: TrafficDeathClaimantLoss[];
  processedTotal: number;
  futureTotal: number;
  totalSupportLoss: number;
  deceasedFaultRate: number;
  /** Kazada kusurlu hak sahibi. Yoksa boş. */
  claimantOwnFault?: { claimantId: string; claimantName: string; rate: number; applyToAll: boolean };
  faultDeductionAmount: number;
  totalAfterFault: number;
  /** Hak sahibi bazlı evlenme sütununun toplamı. Eski kayıtlarda yoktur. */
  totalAfterMarriageProbability?: number;
  /** Yetiştirme gideri düşüldükten sonraki toplam. Eski kayıtlarda yoktur. */
  totalAfterEducationExpense?: number;
  /** Anne/babadan düşülen yetiştirme gideri toplamı. */
  educationExpenseDeductionTotal?: number;
  /** Görünen hak sahiplerinin ZMTS güncel ödeme toplamı. */
  updatedZmtsPaymentTotal?: number;
  /** Görünen hak sahiplerinin Kasko güncel ödeme toplamı. */
  updatedCascoPaymentTotal?: number;
  updatedWorkPaymentTotal?: number;
  /** Hak sahibi bazlı sigorta/kasko mahsubu sonrası destek zararı toplamı. */
  totalAfterClaimantInsurance?: number;
  marriageProbability?: import("./marriageProbability.js").MarriageProbabilityResolution;
  deathExpenses: TrafficDeathExpenseTotals;
  /** SGK rücu: davalılardan istenebilecek kalemler ve faizi */
  sgkRecourse?: import("../sgkRecourse.js").SgkRecourseResult;
  guaranteeRecourse?: import("../guaranteeRecourse.js").GuaranteeRecourseResult;
  priorPaymentsTotal: number;
  priorPaymentsApplied: boolean;
  /** Yeni kart yolu. Eski kayıtlarda yoktur; yoksa priorPayments mahsubu geçerlidir. */
  psdTotal?: number;
  psdDeductibleAfterFault?: number;
  /** PSD mahsup kuralı (rapor/ekran için) */
  psdRule?: import("../psdRule.js").PsdRuleResult;
  /** Peşin sermaye sonrası destek zararı (giderler eklenmeden önce). */
  totalAfterCapitalValue?: number;
  insuranceDeductions?: {
    zmts: import("../trafficInjury/types.js").InsuranceDeductionGroup;
    casco: import("../trafficInjury/types.js").InsuranceDeductionGroup;
  };
  /**
   * ZMTS/Kasko garame sorumluluk payları (görüntüleme + breakdown).
   * Mahsup sonrası kalan zararı veya finalCompensation’ı değiştirmez.
   */
  garameResponsibilityShares?: TrafficDeathGarameResponsibilityShares;
  /**
   * Eğitim / yetiştirme gideri breakdown.
   * finalCompensation’a bu sürümde bağlanmaz.
   */
  educationExpenseDeduction?: TrafficDeathEducationExpenseResult;
  /** "İşlemiş dönemi yıl sonuna kadar uzat" uygulandıysa işlemiş dönem sonu (31.12). */
  processedYearEndDate?: string;
  /** Yabancı para birimiyle hesap bilgisi (tutarlar bu para birimindedir). */
  foreignCurrency?: import("../trafficInjury/types.js").ForeignCurrencyInfo;
  finalCompensation: number;
  warnings: string[];
}
