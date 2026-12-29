import type { IncomeDetail } from "../incomeCore.js";
import type { Trh2010LifeEntry } from "../../data/trh2010.js";
import type { DeathZmtsGarameRow, IncomeMode } from "../types.js";

export type TrafficInjuryPeriodKind =
  | "temporary_incapacity"
  | "processed_permanent"
  | "future_permanent";

export type FuturePeriodPhase = "ACTIVE" | "PASSIVE";

export interface TrafficInjuryPeriodRow {
  startDate: string;
  endDate: string;
  dayCount: number;
  monthlyNetIncome: number;
  dailyNetIncome: number;
  kn?: number;
  discountFactor?: number;
  increasedIncome?: number;
  discountedIncome?: number;
  disabilityRate: number;
  periodDamage: number;
  periodKind: TrafficInjuryPeriodKind;
  /** İşleyecek dönem — aktif/pasif evre (pasifte gelir net asgari ücrettir) */
  phase?: FuturePeriodPhase;
  /** Gelirin bileşenleri: asgari ücret, katsayı, AGİ, pasif dönem */
  incomeDetail?: IncomeDetail;
}

export interface CaregiverPeriodRow {
  startDate: string;
  endDate: string;
  dayCount: number;
  /** Ay seçildiyse süre (ay) — hesap aylık ücret × ay */
  months?: number;
  monthlyWage: number;
  dailyWage: number;
  /** Bu satırda asgari ücret yerine farklı ücret kullanıldı */
  wageOverridden?: boolean;
  kn?: number;
  discountFactor?: number;
  increasedAmount?: number;
  discountedAmount?: number;
  periodDamage: number;
  kind: "processed" | "future";
}

/** Hastane / yol masrafı: her biri ayrı kusur indirimiyle */
export interface OtherExpenseRow {
  kind: "HOSPITAL" | "TRAVEL";
  name: string;
  amount: number;
  faultDeduction: number;
  afterFault: number;
}

export interface CaregiverResult {
  startDate: string;
  endDate: string;
  durationType: "DAY" | "MONTH" | "LIFETIME" | null;
  durationValue: number | null;
  durationDays: number | null;
  wageMode: "minWage" | "custom";
  customMonthlyWage: number | null;
  /** Kullanıcı bitiş tarihini programın bulduğu tarihten farklı yazdı */
  endDateEdited: boolean;
  processedRows: CaregiverPeriodRow[];
  futureRows: CaregiverPeriodRow[];
  processedTotal: number;
  futureTotal: number;
  total: number;
}

export interface ResolvedIncomeInfo {
  incomeMode: IncomeMode;
  monthlyNetAtEvent: number;
  monthlyNetAtCalculation: number;
  dailyNetAtCalculation: number;
  coefficient: number;
  eventDateMinWage: number | null;
}

export interface LifeExpectancyInfo {
  completedAgeYears: number | null;
  ageAtAccident: { years: number; months: number; days: number } | null;
  decimalLifeExpectancy: number | null;
  lifeExpectancyYmd: Trh2010LifeEntry;
  probableLifeEndDate: string | null;
  passivePhaseStartDate: string | null;
  /** Bakiye ömür elle girildiyse kaynağı (TRH 2010 kullanılmadı). */
  manualLifeSource?: string;
  manualLife?: boolean;
}

export interface LegalInterestSegment {
  startDate: string;
  endDate: string;
  annualRatePercent: number;
  calendarDayCount: number;
  interestAmount: number;
}

export interface InsuranceInterestDeductionRow {
  paymentDate: string;
  calculationDate: string;
  principalAmount: number;
  calendarDayCount: number;
  interestSegments: LegalInterestSegment[];
  interestAmount: number;
  principalPlusInterest: number;
  /** TRAFFIC_DEATH ZMTS satırında ödeme kaydına bağ. Mahsup tutarını değiştirmez. */
  paymentId?: string;
  claimantId?: string;
  claimantName?: string | null;
  claimantRelation?: string | null;
  /** Kişi satırları. Mahsup tutarına eklenmez. */
  deathGarameRows?: DeathZmtsGarameRow[];
}

export interface InsuranceDeductionGroup {
  rows: InsuranceInterestDeductionRow[];
  principalTotal: number;
  interestTotal: number;
  deductionTotal: number;
}

export interface InsuranceDeductions {
  zmts: InsuranceDeductionGroup;
  casco: InsuranceDeductionGroup;
  /** İş kazası sigortası ödemeleri (eski sonuçlarda yoktur) */
  work?: InsuranceDeductionGroup;
}

/** Garame / sigorta mahsup aşaması için hazır bağlantı alanları */
export interface InsuranceClaimContext {
  /** Kusur ve PSD sonrası nihai tazminat (sigorta öncesi) */
  claimAmountBeforeGarame: number;
  /** Sigorta yasal faiz mahsubu sonrası nihai tazminat */
  claimAmountAfterInsurance: number;
  /** Toplam zarar (kusur öncesi) — garame dağılımı için */
  totalDamageBeforeFault: number;
  /** Kusur sonrası toplam */
  totalAfterFault: number;
  /** PSD sonrası toplam */
  totalAfterPSD: number;
  injuredFaultRate: number;
  /** garameEnabled=true kayıtların faizli mahsup tutarları — garame motoru için */
  garameInterestContext: Array<{
    paymentId: string;
    kind: "zmts" | "casco" | "work";
    principalPlusInterest: number;
  }>;
}

export interface TrafficInjuryCalculationResult {
  resolvedIncome: ResolvedIncomeInfo;
  dailyNetIncome: number;
  /** İşleyecek dönem artış/iskonto oranı (%). Eski sonuçlarda yoktur (10 kabul edilir). */
  increaseRatePercent?: number;
  processedPeriods: TrafficInjuryPeriodRow[];
  temporaryIncapacityPeriods: TrafficInjuryPeriodRow[];
  futurePeriods: TrafficInjuryPeriodRow[];
  /** Askerlik dönemi (hesap yapılmaz). Yoksa null; eski sonuçlarda yoktur. */
  militaryPeriod?: { startDate: string; endDate: string } | null;
  /** "18 yaşından başlat" seçildiyse sürekli iş göremezliğin başladığı 18. doğum günü. */
  permanentStartAt18Date?: string;
  /** Yaralanan kazadan sonra vefat ettiyse vefat tarihi (zarar bu tarihte biter). */
  injuredDeathDate?: string;
  /** "İşlemiş dönemi yıl sonuna kadar uzat" uygulandıysa işlemiş dönem sonu (31.12). */
  processedYearEndDate?: string;
  /** ZMTS kişi başı limit kontrolü (davalılarda ZMTS sigortacısı varsa) */
  zmtsLimitCheck?: import("./zmtsLimitCheck.js").ZmtsLimitCheck;
  /** Yabancı para birimiyle hesap bilgisi (tutarlar bu para birimindedir). */
  foreignCurrency?: ForeignCurrencyInfo;
  /** "18 yaş altı çocuk için geçici iş göremezlik hesaplanmasın" seçildi; rapor günleri maluliyet oranıyla hesaplandı. */
  temporaryIncapacitySkippedUnder18?: boolean;
  /** Rapor günleri hiç hesaplanmadı ("boş bırak"). */
  temporaryIncapacityBlankUnder18?: boolean;
  temporaryIncapacityTotal: number;
  processedPermanentTotal: number;
  futurePermanentTotal: number;
  totalDamageBeforeFault: number;
  injuredFaultRate: number;
  faultDeductionAmount: number;
  totalAfterFault: number;
  /** Geçici İG için ayrı kusur indirimi */
  temporaryIncapacityFaultDeduction: number;
  temporaryIncapacityAfterFault: number;
  /** Maluliyet (işlemiş + işleyecek) toplamı ve ayrı kusur indirimi */
  permanentTotal: number;
  permanentFaultDeduction: number;
  permanentAfterFault: number;
  /** Kusur sonrası maluliyetten PSD düşüldükten sonra kalan (PSD/ZMTS/Kasko yalnız maluliyetten düşülür) */
  permanentAfterPSD?: number;
  /** PSD, ZMTS ve Kasko düşüldükten sonra kalan maluliyet zararı */
  permanentAfterInsurance?: number;
  /** Sosyal yardım (geçici iş göremezlik) ödeneği: toplam, kusur dışı kısmı, fiilen düşülen */
  socialAidTotal?: number;
  socialAidDeductible?: number;
  socialAidApplied?: number;
  temporaryIncapacityAfterSocialAid?: number;
  totalAfterSocialAid?: number;
  /** Hastane ve yol masrafları (her biri ayrı kusur indirimiyle nihai tazminata eklenir) */
  otherExpenses?: OtherExpenseRow[];
  /** SGK'nın karşıladığı (hesaba girmeyen) hastane giderleri */
  sgkCoveredExpenses?: Array<{ name: string; amount: number }>;
  otherExpensesTotal?: number;
  otherExpensesFaultDeduction?: number;
  otherExpensesAfterFault?: number;
  /** Bakıcı gideri (yoksa null) ve ayrı kusur indirimi */
  caregiver: CaregiverResult | null;
  caregiverTotal: number;
  caregiverFaultDeduction: number;
  caregiverAfterFault: number;
  psdTotal: number;
  psdDeductibleAfterFault: number;
  /** PSD mahsup kuralı ve ara adımları (rapor/ekran için) */
  psdRule?: import("../psdRule.js").PsdRuleResult;
  socialAidRule?: import("../psdRule.js").PsdRuleResult;
  /** SGK rücu: davalılardan istenebilecek kalemler ve faizi */
  sgkRecourse?: import("../sgkRecourse.js").SgkRecourseResult;
  guaranteeRecourse?: import("../guaranteeRecourse.js").GuaranteeRecourseResult;
  /** SGK'nın kusur uyguladığı (olduğu gibi düşülen) PSD / ödenek tutarı */
  psdFaultApplied?: number;
  socialAidFaultApplied?: number;
  totalAfterPSD: number;
  lifeExpectancy: LifeExpectancyInfo;
  /** Motor tarafından çözümlenen maluliyet oranı (%) */
  permanentDisabilityRate: number;
  probableLifeEndDate: string | null;
  passivePhaseStartDate: string | null;
  finalCompensationBeforeInsurance: number;
  insuranceDeductions: InsuranceDeductions;
  finalCompensationAfterInsurance: number;
  insuranceClaimContext: InsuranceClaimContext;
  /** Dönemler arası boşluk kullanıcı onayıyla kesintisiz kabul edildi */
  temporaryIncapacityGapIgnored?: boolean;
  /** Kesintisiz geçici İG aralığı (ignoreGap=true iken) */
  temporaryIncapacityEffectiveRange?: { startDate: string; endDate: string } | null;
  warnings: string[];
}

export interface FuturePeriodSegment {
  startDate: string;
  endDate: string;
  /** Takvim yılına göre KN dönemi (1-tabanlı) — KN = 1,10 ^ periodIndex */
  periodIndex: number;
  phase: FuturePeriodPhase;
}

export interface ForeignCurrencyInfo {
  code: "EUR" | "USD" | "GBP";
  symbol: string;
  name: string;
  /** 1 yabancı para = rate TL */
  rate: number | null;
  rateDate: string;
  rateAuto: boolean;
  passiveMonthly: number;
}
