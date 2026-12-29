import type { PsdSettings } from "./psdRule.js";
/**
 * Discriminated CalculationDraft — schemaVersion 2
 * Yalnızca veri girişi / doğrulama; aktüeryal hesap yok.
 */

export const CALCULATION_SCHEMA_VERSION = 2 as const;

export type CalculationType =
  | "TRAFFIC_INJURY"
  | "TRAFFIC_DEATH"
  | "WORK_INJURY"
  | "WORK_DEATH"
  /** SGK rücu (yaralanma): şimdilik iş kazası yaralanma ile aynı yapıdadır. */
  | "SGK_RECOURSE_INJURY"
  /** SGK rücu (ölüm): iş kazası ölüm ile aynı yapıdadır. */
  | "SGK_RECOURSE_DEATH"
  /** Güvence Hesabına açılan dava (yaralanma): trafik kazası yaralanma ile aynı yapıdadır. */
  | "GUARANTEE_FUND_INJURY"
  /** Güvence Hesabına açılan dava (ölüm): trafik kazası ölüm ile aynı yapıdadır. */
  | "GUARANTEE_FUND_DEATH"
  /** Güvence Hesabı rücu (yaralanma): trafik yaralanma hesabı + Güvence Hesabının ödedikleri ve rücu. */
  | "GUARANTEE_RECOURSE_INJURY" | "MALPRACTICE_INJURY"
  /** Güvence Hesabı rücu (ölüm): trafik ölüm hesabı + Güvence Hesabının ödedikleri ve rücu. */
  | "GUARANTEE_RECOURSE_DEATH" | "MALPRACTICE_DEATH";

export type Gender = "male" | "female";
export type IncomeAmountKind = "gross" | "net";
export type IncomeSourceType =
  | "min_wage"
  | "payroll"
  | "comparable"
  | "chamber"
  | "witness"
  | "other"
  | "sgk"
  | "wage";

export type RelationType =
  | "spouse"
  | "child"
  | "mother"
  | "father"
  | "sibling"
  | "other";

export type LiablePartyType =
  | "plaintiff"
  | "defendant"
  | "employer"
  | "subcontractor"
  | "third_party"
  | "other";

export interface CommonCaseInfo {
  internalFileName?: string;
  /** Seçimlik: işlemiş dönem hesap tarihinin yılı sonuna (31.12) kadar uzatılır (o yılın asgari ücreti belliyse). */
  extendProcessedToYearEnd?: boolean;
  courtName?: string;
  caseNumber?: string;
  eventDate: string;
  calculationDate: string;
  eventDescription?: string;
  /** Trafik hesapları */
  insuranceCompany?: string;
  policyNumber?: string;
  coverageNotes?: string;
  /** İş kazası hesapları */
  eventLocation?: string;
  workplaceName?: string;
  workplaceRegistryNo?: string;
  accidentNotificationDate?: string;
  fileNote?: string;
}

export interface IncomePeriod {
  id: string;
  startDate: string;
  endDate?: string;
  amount: number;
  amountKind: IncomeAmountKind;
  sourceType: IncomeSourceType;
  documentSource?: string;
  label?: string;
}

export interface LiableParty {
  id: string;
  partyType: LiablePartyType;
  name: string;
  faultRatio: number;
}

export interface LiabilityBlock {
  /** Zarar gören / işçi kusuru */
  injuredFaultRatio: number;
  parties: LiableParty[];
  /** Trafik: dava dışı kusur (hesap indirimine dahil edilmez) */
  externalFaultRatio?: number;
  /** İş kazası: kaçınılmazlık oranı (0–100) */
  inevitabilityRatio?: number;
}

export interface PersonBase {
  fullName?: string;
  birthDate: string;
  gender: Gender;
  occupation?: string;
  employmentStatus?: string;
  retirementStatus?: string;
  insuranceStatus?: string;
  notes?: string;
}

export interface InjuredPerson extends PersonBase {
  workStatus?: string;
}

export type PlaintiffGender = "FEMALE" | "MALE" | "";

export type DefendantType =
  | "INDIVIDUAL_DRIVER"
  | "INDIVIDUAL_VEHICLE_OWNER"
  | "CORPORATE_VEHICLE_OWNER"
  | "COMPULSORY_TRAFFIC_INSURER"
  | "CASCO_INSURER"
  /** İş kazası dosyalarına özel davalılar */
  | "EMPLOYER"
  | "SUBCONTRACTOR"
  | "EMPLOYER_REPRESENTATIVE"
  | "WORK_ACCIDENT_INSURER";

export interface PlaintiffInfo {
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: PlaintiffGender;
  /** Yaralanan kişi kazadan sonra vefat etti mi? */
  diedAfterAccident?: boolean;
  /** Vefat tarihi (yyyy-MM-dd): zarar bu tarihte biter. */
  deathDate?: string;
}

export interface DefendantParty {
  id: string;
  type: DefendantType;
  firstName?: string;
  lastName?: string;
  organizationName?: string;
}

export type TrafficDeathResponsibleType =
  | "INDIVIDUAL_DRIVER"
  | "INDIVIDUAL_VEHICLE_OWNER"
  | "CORPORATE_VEHICLE_OWNER"
  /** İş kazası dosyalarına özel sorumlu taraflar */
  | "EMPLOYER"
  | "SUBCONTRACTOR"
  | "EMPLOYER_REPRESENTATIVE";

export interface TrafficDeathResponsibleParty {
  id: string;
  type: TrafficDeathResponsibleType;
  faultRatio: number;
  /** Kişinin kim olduğu (ör. Ustabaşı). Yalnız "İşveren yetkilisi / diğer" satırlarında; birden fazla olabilir. */
  name?: string;
}

export interface TrafficInjuryParties {
  plaintiff: PlaintiffInfo;
  defendants: DefendantParty[];
}

/** Bakiye ömür TRH 2010 yerine elle girildi (ör. yurt dışında yaşayan için o ülkenin yaşam tablosu). */
export interface ManualLifeExpectancy {
  /** Ondalıklı yıl, ör. 25,08 */
  years: number;
  /** Kaynak, ör. "Almanya yaşam tablosu 2021/23" */
  source?: string;
}

/** Geçerli elle bakiye ömür (0 < yıl ≤ 120); değilse null. */
export function manualLifeYears(m: ManualLifeExpectancy | null | undefined): number | null {
  const y = m?.years;
  return typeof y === "number" && Number.isFinite(y) && y > 0 && y <= 120 ? y : null;
}

export interface DeceasedPerson extends PersonBase {
  deathDate: string;
  maritalStatus?: string;
  /** Elle girilen bakiye ömür (yoksa TRH 2010). */
  manualLifeExpectancy?: ManualLifeExpectancy;
}

export interface EmployeePerson extends PersonBase {
  jobAtEvent?: string;
}

export interface DeceasedEmployee extends PersonBase {
  deathDate: string;
  jobAtEvent?: string;
}

export interface EmploymentInfo {
  employerName?: string;
  subEmployerName?: string;
  hireDate?: string;
  leaveDate?: string;
  jobAtEvent?: string;
  insuranceStatus?: string;
}

export interface DisabilityBlock {
  permanentDisabilityRate?: number;
  disabilityStartDate?: string;
  /**
   * Kaza tarihinde 18 yaşından küçük yaralanan: sürekli iş göremezlik zararı 18 yaşını doldurduğu tarihten başlasın mı?
   * Yoksa/false: kaza tarihinden (bugünkü hesap).
   */
  startAt18?: boolean;
  reportDate?: string;
  reportBasis?: string;
  earningCapacityLoss?: boolean;
  notes?: string;
  caregiverNeeded?: boolean;
}

export interface TemporaryIncapacityPeriod {
  id: string;
  startDate: string;
  endDate: string;
  dayCount?: number;
  rate?: number;
  notes?: string;
}

export type AverageIncomeKind = "min_wage" | "tuik" | "union" | "witness" | "other";

export interface AverageIncomeSource {
  id: string;
  kind: AverageIncomeKind;
  label?: string;
  amountKind: IncomeAmountKind;
  amount: number;
  netAmount?: number;
}

export type IncomeMode = "minWage" | "fixed" | "average" | "coefficient" | "periods";

/** Dönem dönem ücret: kazadan sonra bilinen ücretler (bordro, meslek odası yazısı…). */
export interface WagePeriodRow {
  id: string;
  startDate: string;
  endDate: string;
  amount: number;
  /** Girilen tutar net mi brüt mü; brüt o ayın vergisiyle nete çevrilir */
  amountKind: "net" | "gross";
}

export interface AccidentIncomeBlock {
  incomeMode: IncomeMode;
  fixedAmount: number | null;
  useAverage?: boolean;
  averageSources: AverageIncomeSource[];
  averageNetResult?: number;
  /** Katsayı modu: bilinen net ücret */
  coefficientKnownWage?: number | null;
  /** Katsayı modu: kullanıcının girdiği net asgari ücret */
  coefficientMinWage?: number | null;
  /**
   * Katsayının dayanağı: NET (varsayılan) net ücret / net asgari ücret;
   * GROSS brüt ücret / brüt asgari ücret — her dönem brüt asgari ücret × katsayı nete çevrilir.
   * GROSS seçiliyken coefficientKnownWage ve coefficientMinWage brüt tutarlardır.
   */
  coefficientBasis?: "NET" | "GROSS";
  /** Dönem dönem ücret modu: satırlar (31.12.2021 ve öncesi tutarlar AGİ hariç) */
  wagePeriods?: WagePeriodRow[];
  /**
   * AGİ için kaza tarihindeki aile durumu (31.12.2021 ve öncesi dönemler).
   * Seçilmezse bekâr AGİ'si dahil net asgari ücret kullanılır.
   */
  agiFamily?: { maritalStatus: "SINGLE" | "MARRIED_SPOUSE_WORKING" | "MARRIED_SPOUSE_NOT_WORKING" | "NO_AGI"; childCount: number } | null;
}

export interface CaregiverExpenseRow {
  id: string;
  startDate: string;
  endDate: string;
  /** Aylık bakıcı ücreti (wageMode="custom" iken) */
  amount: number;
  /** Süre türü: gün, ay (30 gün) veya ömür boyu. Eski kayıtlarda yoktur. */
  durationType?: "DAY" | "MONTH" | "LIFETIME";
  /** Gün ya da ay sayısı (ay için 4,5 gibi küsuratlı olabilir) */
  durationValue?: number | null;
  /** Ücret: net asgari ücret (otomatik) veya elle yazılan sabit aylık tutar */
  wageMode?: "minWage" | "custom";
  /**
   * Asgari ücret dönemine göre farklı aylık ücret. periodStart = asgari ücret döneminin
   * başlangıç tarihi. Boş/0 ise o dönemde net asgari ücret kullanılır.
   */
  wageOverrides?: Array<{ periodStart: string; amount: number }>;
}

export type ExpensePaidBy = "CLAIMANT" | "SGK";

export interface ExpenseItem {
  id: string;
  name: string;
  /** Hastane/tedavi gideri: kim ödedi? SGK karşıladıysa hesaba girmez (boşsa davacı). */
  paidBy?: ExpensePaidBy;
  category?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  amount: number;
  monthlyAmount?: number;
  notes?: string;
}

export interface PriorPayment {
  id: string;
  payer?: string;
  paymentType?: string;
  date?: string;
  amount: number;
  notes?: string;
}

export interface InsuranceInfo {
  company?: string;
  policyNumber?: string;
  coverageNotes?: string;
}

export type BeneficiaryClaimantStatus = "PLAINTIFF" | "OUT_OF_CASE";

export interface Beneficiary {
  id: string;
  fullName: string;
  /** Elle girilen bakiye ömür (yoksa TRH 2010). */
  manualLifeExpectancy?: ManualLifeExpectancy;
  relation: RelationType;
  birthDate: string;
  gender: Gender;
  claimantStatus?: BeneficiaryClaimantStatus;
  educationStatus?: string;
  workStatus?: string;
  dependencyStatus?: string;
  claimsSupport?: boolean;
  remarried?: boolean;
  remarriageDate?: string | null;
  /** Kazadan sonra vefat ettiyse vefat tarihi: kişi bu tarihte paydan çıkar. */
  deathDate?: string | null;
  /** Çocuk: kazadan sonra evlendi mi; evlenme tarihinde paydan çıkar. */
  marriedAfterEvent?: boolean;
  marriageDate?: string | null;
  /** Çocuk: öğrenim durumu (destek yaş sınırı önerisi için). */
  childEducationLevel?: DeceasedChildEducationLevel | null;
  /** Çocuk: destek yaş sınırı. Yoksa öneri: yükseköğrenim 25, erkek 18, kız 22. */
  supportEndAge?: 18 | 20 | 22 | 25 | null;
  notes?: string;
}

export interface SupportRelation {
  id: string;
  beneficiaryId: string;
  startDate?: string;
  endDate?: string;
  actualSupport?: boolean;
  supportShareInput?: number;
  educationOngoing?: boolean;
  remarriageAssessment?: string;
  specialNotes?: string;
}

export interface DeathExpenseBlock {
  preDeathTreatment?: number;
  /** Kullanıcı düzenleyebilir; yoksa varsayılan “Ölüm öncesi tedavi gideri”. */
  preDeathTreatmentName?: string;
  /** Cenaze gideri satırının adı (değiştirilebilir) */
  funeralCostName?: string;
  preDeathIncomeLossNotes?: string;
  funeralCost?: number;
  transportCost?: number;
  otherExpenses: ExpenseItem[];
  /** Ölüm öncesi tedavi giderini kim ödedi? SGK karşıladıysa hesaba girmez (boşsa davacı). */
  preDeathTreatmentPaidBy?: ExpensePaidBy;
  /** SGK cenaze ödeneği: cenaze giderinden düşülür */
  funeralAid?: {
    amount?: number;
    paymentDate?: string;
    faultApplied?: boolean;
    /** Boşsa iş kazasında FULL, trafik kazasında NONE */
    mode?: "NONE" | "FULL" | "HALF" | "MANUAL";
    manualRate?: number;
  };
}

export interface SgkIncomeRecord {
  id: string;
  incomeKind?: string;
  startDate?: string;
  monthlyAmount?: number;
  paidPeriodNotes?: string;
  recourseNotes?: string;
  documentNotes?: string;
}

export interface SgkDeathIncomeRecord {
  id: string;
  beneficiaryId?: string;
  incomeKind?: string;
  startDate?: string;
  monthlyAmount?: number;
  bindingRatio?: number;
  documentDate?: string;
  documentNotes?: string;
}

/* ---------- SGK rücu: SGK'nın ödedikleri ve faizi ---------- */

export type SgkRecourseCategoryKey = "psd" | "tempAid" | "treatment" | "funeralAid";

export interface SgkRecourseItem {
  id: string;
  notes?: string;
  /** PSD: gelirin onay tarihi · diğerleri: ödeme tarihi */
  date?: string;
  amount?: number;
  /** SGK bu tutara kusur oranını uygulamış: olduğu gibi istenir */
  faultApplied?: boolean;
}

export interface SgkInterestSettings {
  /** Faiz başlangıcı: kalemin kendi tarihi (varsayılan) ya da dava tarihi */
  start?: "OWN_DATE" | "LAWSUIT_DATE";
  lawsuitDate?: string;
  /** Faiz türü: yasal (varsayılan), avans (ticari), elle oran */
  type?: "LEGAL" | "ADVANCE" | "MANUAL";
  manualRate?: number;
  /** Faiz bitiş tarihi (boşsa hesap tarihi) */
  endDate?: string;
}

export interface SgkRecourseCategory {
  items?: SgkRecourseItem[];
  /** Davalı kimliği → işveren / üçüncü kişi */
  roles?: Record<string, "EMPLOYER" | "THIRD_PARTY">;
  /** İşveren ile üçüncü kişi birlikte (müteselsil) mi sorumlu */
  jointLiability?: boolean | null;
  /** Ödenek / tedavi / cenaze: tutar × kusur (varsayılan) ya da üçüncü kişide yarısı */
  mode?: "FULL" | "HALF";
  interest?: SgkInterestSettings;
  /** Tedavi gideri: kaza iş kazası değil (normal trafik kazası) — SGK kural olarak geri isteyemez */
  notWorkAccident?: boolean;
  /** SGK'nın dava ile bu kalem için talep ettiği tutar (isteğe bağlı; yalnız sonuçta yan yana gösterilir) */
  claimedAmount?: number | null;
}

export interface SgkRecourseBlock {
  psd?: SgkRecourseCategory;
  tempAid?: SgkRecourseCategory;
  treatment?: SgkRecourseCategory;
  funeralAid?: SgkRecourseCategory;
}

export interface CapitalValueDocument {
  id: string;
  personLabel?: string;
  beneficiaryId?: string;
  amount?: number;
  documentDate?: string;
  documentNumber?: string;
  recourseIndicated?: boolean;
  /** SGK bu tutara kusur oranını zaten uygulamış: olduğu gibi düşülür */
  faultApplied?: boolean;
  notes?: string;
}

/** Garame satırının bağlandığı dosya içi kişi kaydı */
export type InsuranceGarameSubjectRef = "plaintiff";

/**
 * Garame dağılımı — tek yaralı/hak sahibi satırı.
 * Kullanıcı: subjectRef veya externalPersonLabel.
 * Motor çıktıları: claimAmount … payableAfterPersonLimit.
 */
/**
 * TRAFFIC_DEATH ZMTS garame satırı. Hak sahibi claimantId ile bağlanır.
 * Dağıtım formülü bu satırlardan türetilmez; mevcut mahsup tutarını değiştirmez.
 */
export interface DeathZmtsGarameRow {
  claimantId: string;
  claimantName?: string;
  claimantStatus?: "PLAINTIFF" | "OUT_OF_CASE";
  claimantRelation?: string;
  paymentDate?: string;
  paymentAmount?: number;
  /** Kişi başı limit. Mevcut ZMTS alan adıyla aynıdır. */
  liabilityLimit?: number;
  /** Kaza başı limit. Mevcut ZMTS alan adıyla aynıdır. */
  accidentLimit?: number;
}

export interface InsuranceGarameEntry {
  id: string;
  subjectRef?: InsuranceGarameSubjectRef;
  /** Dosya dışı kaza mağduru tanımı — yalnızca subjectRef yokken */
  externalPersonLabel?: string;
  claimAmount?: number;
  garameBasisAmount?: number;
  garameRatio?: number;
  accidentLimitShare?: number;
  payableAfterPersonLimit?: number;
}

export interface InsurancePaymentRecord {
  id: string;
  paymentDate: string;
  paymentAmount: number;
  /** Kişi başı limit (TL) */
  liabilityLimit: number;
  /** Kaza başı limit (TL) */
  accidentLimit?: number;
  /** parties.defendants[].id — ilgili sigorta davalısına referans */
  defendantId?: string;
  /** Garame dağılım satırları */
  garameEntries?: InsuranceGarameEntry[];
  /** Garame hesabı bu ödeme kaydı için uygulanacak mı (varsayılan: kapalı) */
  garameEnabled?: boolean;
  /**
   * TRAFFIC_DEATH ZMTS: ödemenin yapıldığı davacı.
   * Eski kayıtlarda yoktur; yoksa rastgele kişiye bağlanmaz.
   */
  claimantId?: string;
  claimantName?: string;
  claimantRelation?: string;
  /** Garame açıkken kişi satırları. Kapalıyken normal ödeme alanları geçerlidir. */
  deathGarameRows?: DeathZmtsGarameRow[];
}

export interface CareExpensesBlock {
  temporaryCaregiver?: boolean;
  permanentCaregiver?: boolean;
  careStartDate?: string;
  careEndDate?: string;
  monthlyCareCost?: number;
  treatmentCost?: number;
  hospitalCost?: number;
  prosthesisCost?: number;
  otherExpenses: ExpenseItem[];
}

/** Ortak üst alanlar */
interface DraftBase {
  schemaVersion: typeof CALCULATION_SCHEMA_VERSION | number;
  common: CommonCaseInfo;
}

export interface TrafficInjuryDraft extends DraftBase {
  /** ZMTS kişi başı limit hangi tarihteki tarifeden (ödeme satırında limit yoksa limit kontrolünde kullanılır) */
  zmtsLimitBasis?: "ACCIDENT" | "CALCULATION";
  /** Geçici iş göremezlik ZMTS sakatlık limitinin içinde mi? Boşsa kaza tarihine göre (04.12.2021 ve sonrası: evet). */
  zmtsTemporaryInLimit?: boolean;
  /** PSD mahsup seçimleri (trafik: tamamı/yarısı/düşülmesin · iş kazası: işveren/üçüncü kişi, müteselsil) */
  psdSettings?: PsdSettings;
  /** SGK rücu: SGK'nın ödedikleri ve faizi */
  sgkRecourse?: SgkRecourseBlock;
  guaranteeRecourse?: import("./guaranteeRecourse.js").GuaranteeRecourseBlock;
  /** İş kazası yaralanma da aynı yapıyı ve aynı hesap motorunu kullanır. */
  calculationType: "TRAFFIC_INJURY" | "WORK_INJURY" | "SGK_RECOURSE_INJURY" | "GUARANTEE_FUND_INJURY" | "GUARANTEE_RECOURSE_INJURY" | "MALPRACTICE_INJURY";
  parties: TrafficInjuryParties;
  liability: LiabilityBlock;
  disability: DisabilityBlock;
  temporaryIncapacityPeriods: TemporaryIncapacityPeriod[];
  /** Dönemler arası boşlukları kesintisiz geçici İG olarak hesapla */
  temporaryIncapacityIgnoreGaps?: boolean;
  /**
   * Kaza tarihinde 18 yaş altı ve çalışmayan çocuk: geçici iş göremezlik hesaplanmasın (seçimlik).
   * İşaretliyse rapor günleri geçici iş göremezlik yerine maluliyet oranıyla hesaplanır.
   */
  temporaryIncapacitySkipUnder18?: boolean;
  /** temporaryIncapacitySkipUnder18 ile birlikte: rapor günleri hiç hesaplanmaz ("boş bırak"). */
  temporaryIncapacityUnder18Blank?: boolean;
  accidentIncome: AccidentIncomeBlock;
  hospitalExpenses: ExpenseItem[];
  travelExpenses: ExpenseItem[];
  caregiverExpenses: CaregiverExpenseRow[];
  passivePhaseAge?: number;
  /** Yurt dışında yaşayan: hesap yabancı para birimiyle (seçimlik). */
  foreignCurrency?: import("./foreignCurrency.js").ForeignCurrencySettings;
  /** Yaralananın bakiye ömrü elle girildi (yoksa TRH 2010). */
  manualLifeExpectancy?: ManualLifeExpectancy;
  /** İşlemiş dönem başlangıcı (varsayılan: common.eventDate) */
  processedPeriodStartDate?: string;
  /** İşlemiş dönem bitişi (varsayılan: common.calculationDate) */
  processedPeriodEndDate?: string;
  capitalValueDocuments: CapitalValueDocument[];
  /**
   * Sosyal yardım ödeneği belgeleri. Peşin sermaye kayıtlarından bağımsızdır.
   * Hesap motoruna dahil değildir; eski kayıtlarda yoktur.
   */
  sosyalYardimOdenekleri?: CapitalValueDocument[];
  zmtsPayments: InsurancePaymentRecord[];
  cascoPayments: InsurancePaymentRecord[];
  /** İş kazası sigortası ödemeleri (yalnız iş kazası dosyaları). Eski kayıtlarda yoktur. */
  workInsurerPayments?: InsurancePaymentRecord[];
  /** Askerlik (yalnız erkek). Yapmamışsa askerlik dönemi sürekli iş göremezlik hesabından çıkarılır. Eski kayıtlarda yoktur. */
  military?: InjuryMilitaryBlock;
}

export interface InjuryMilitaryBlock {
  status: "COMPLETED" | "NOT_COMPLETED" | null;
  durationMonths?: 6 | 12 | null;
  gapYears?: 1 | 2 | null;
}

export type DeceasedEmploymentStatus = "WORKING" | "NOT_WORKING" | null;

export type DeceasedMaritalStatus = "MARRIED" | "SINGLE" | "DIVORCED";

export type DeceasedMilitaryStatus = "COMPLETED" | "NOT_COMPLETED";

export type DeceasedChildEducationLevel =
  | "preschool"
  | "primary"
  | "middle"
  | "high"
  | "university"
  | "postgraduate"
  | "graduate"
  | "not_in_education"
  | "other";

export interface DeceasedChildRecord {
  id: string;
  gender: Gender;
  educationLevel: DeceasedChildEducationLevel | null;
  educationOther?: string;
}

export interface DeceasedFamilyInfo {
  maritalStatus: DeceasedMaritalStatus | null;
  militaryStatus: DeceasedMilitaryStatus | null;
  militaryServiceStartDate?: string | null;
  militaryServiceDurationMonths?: 6 | 12 | null;
  /** Askerlik yapmamış: öğrenim bitişi ile askerlik arasındaki ara (yıl). Varsayılan 1. */
  militaryGapYears?: 1 | 2 | null;
  educationStatus?: DeceasedChildEducationLevel | null;
  educationOtherDescription?: string;
  hasChildren: boolean | null;
  childrenCount: number;
  children: DeceasedChildRecord[];
  /**
   * Evli veya dul, tek çocuklu müteveffa: farazi 2. çocuk eklensin mi (Yargıtay 2022 sonrası, seçimlik).
   * Evli: çocuk ölümden 2 yıl sonra; dul: yeniden evlenme ölümden 2 yıl sonra, çocuk ondan 2 yıl sonra.
   */
  probableExtraChild?: boolean;
  /** Dul, çocuksuz müteveffa: yeniden evlenme + kaç farazi çocuk. Yoksa 2. */
  widowProbableChildCount?: 1 | 2;
  /** Dul, 2+ çocuklu: yeniden evlenme (ölümden 2 yıl sonra muhtemel eş), farazi çocuk eklenmez (seçimlik). */
  widowRemarriage?: boolean;
  /** Kullanıcı farazi aile kurallarını kapattı: muhtemel eş / farazi çocuk eklenmez. */
  probableFamilyDisabled?: boolean;
  /** Eş çıkınca (yeniden evlenme/vefat) muhtemel eşle birlikte kaç farazi çocuk (0: yalnız eş). */
  probableSpouseAfterExitChildCount?: 0 | 1 | 2;
  /**
   * Farazi evlenme "belirli bir yaşta" (18–40, tam yaş). Yoksa bugünkü kural: bekârda öğrenim/askerlik
   * bitiminden, dulda ölümden, evlide eşin çıkışından 2 yıl sonra.
   */
  probableMarriageAge?: number;
  /**
   * Eş (yeniden evlenme veya vefat ile) destekten çıktığında, doğacak farazi çocuk kalmamışsa da
   * müteveffanın eşin çıkışından 2 yıl sonra yeniden evleneceği kabul edilsin mi (seçimlik).
   */
  probableSpouseAfterExit?: boolean;
}

/** Kullanıcı girdisi. Oran ve tutar motor tarafından türetilir. */
export interface MarriageProbabilityDeductionState {
  under18ChildCount: number;
  note?: string;
}

/** Eğitim / yetiştirme gideri. Not + öğrenimin bitirileceği tarih. */
export interface EducationExpenseDeductionState {
  notes: string;
  /** ISO yyyy-MM-dd. Yoksa hesap üretilmez (eski kayıt uyumu). */
  educationEndDate?: string;
  /**
   * Baba hak sahibiyken annenin de yetiştirme giderine dahil edilip edilmeyeceği.
   * Baba yoksa anne her zaman dahildir. Yoksa/false: yalnız baba.
   */
  includeMother?: boolean;
  /**
   * Kaza tarihinde 18 yaşından küçük müteveffa: destek 18 yaşını doldurduğu tarihten başlasın mı?
   * Yoksa/false: kaza (ölüm) tarihinden.
   */
  supportStartAt18?: boolean;
  /** Kaza tarihinde 18 yaşından küçük müteveffa: yetiştirme gideri düşülmesin mi? Yoksa/false: düşülür. */
  skipRearingDeduction?: boolean;
  /** Okula giden, öğrenimi 18 yaşından sonra bitecek müteveffa: yetiştirme gideri 18 yaşını doldurduğu tarihte bitsin (yoksa öğrenim bitişinde). */
  rearingEndAt18?: boolean;
}

export interface TrafficDeathDraft extends DraftBase {
  /** PSD mahsup seçimleri (yaralanma ile aynı) */
  psdSettings?: PsdSettings;
  /** SGK rücu: SGK'nın ödedikleri ve faizi */
  sgkRecourse?: SgkRecourseBlock;
  guaranteeRecourse?: import("./guaranteeRecourse.js").GuaranteeRecourseBlock;
  /** İş kazası ölüm de aynı yapıyı ve aynı hesap motorunu kullanır. */
  calculationType: "TRAFFIC_DEATH" | "WORK_DEATH" | "SGK_RECOURSE_DEATH" | "GUARANTEE_FUND_DEATH" | "GUARANTEE_RECOURSE_DEATH" | "MALPRACTICE_DEATH";
  /** Pay hesabı: PAY (varsayılan) tablodaki kesirle aynen; PERCENT yuvarlanmış yüzde ile. */
  shareMethod?: "PAY" | "PERCENT";
  employmentStatus: DeceasedEmploymentStatus;
  deceased: DeceasedPerson;
  deceasedFamilyInfo?: DeceasedFamilyInfo;
  accidentIncome: AccidentIncomeBlock;
  nonWorkingSelectedIncome: number | null;
  incomePeriods: IncomePeriod[];
  beneficiaries: Beneficiary[];
  supportRelations: SupportRelation[];
  liability: LiabilityBlock;
  deceasedFaultRate?: number;
  /** Pasif dönem başlangıç yaşı; boşsa öneri (iş kazası + kadın 55, diğer 60). Hesabı değiştirmez. */
  passivePhaseAge?: number;
  /** Yurt dışında yaşayan: hesap yabancı para birimiyle (seçimlik). */
  foreignCurrency?: import("./foreignCurrency.js").ForeignCurrencySettings;
  responsibleParties?: TrafficDeathResponsibleParty[];
  externalFaultRate?: number;
  /**
   * Kazada kendisi de kusurlu olan hak sahibi (ör. aracı kullanan baba). Yoksa boş.
   * applyToAll: true ise bu kusur diğer hak sahiplerinin tazminatından da düşülür; varsayılan yalnız kendisi.
   */
  claimantOwnFault?: { claimantId: string; rate: number; applyToAll?: boolean } | null;
  /** @deprecated */
  claimantFaultRates?: Record<string, number>;
  deathExpenses: DeathExpenseBlock;
  priorPayments: PriorPayment[];
  insurance: InsuranceInfo;
  /**
   * Sosyal yardım ödeneği. Yaralanma ile aynı kayıt yapısıdır.
   * Hesap motoruna dahil değildir; eski kayıtlarda yoktur.
   */
  sosyalYardimOdenekleri?: CapitalValueDocument[];
  /** Peşin sermaye değeri. Eski kayıtlarda yoktur; yoksa önceki ödeme mahsubu korunur. */
  capitalValueDocuments?: CapitalValueDocument[];
  /** ZMTS ödemeleri. Eski kayıtlarda yoktur. */
  zmtsPayments?: InsurancePaymentRecord[];
  /** Kasko ödemeleri. Eski kayıtlarda yoktur. */
  cascoPayments?: InsurancePaymentRecord[];
  /** ZMTS poliçe limiti ve garame ayarı. */
  zmtsGarame?: DeathGarameSettings;
  /** Kasko poliçe limiti ve garame ayarı. */
  cascoGarame?: DeathGarameSettings;
  /** İş kazası sigortası ödemeleri (yalnız iş kazası ölümlü). Eski kayıtlarda yoktur. */
  workInsurerPayments?: InsurancePaymentRecord[];
  /** İş kazası sigortası poliçe limiti ve garame ayarı. */
  workGarame?: DeathGarameSettings;
  marriageProbabilityDeduction?: MarriageProbabilityDeductionState;
  educationExpenseDeduction?: EducationExpenseDeductionState;
}

export interface WorkInjuryDraft extends DraftBase {
  calculationType: "WORK_INJURY";
  employee: EmployeePerson;
  employment: EmploymentInfo;
  incomePeriods: IncomePeriod[];
  liability: LiabilityBlock;
  disability: DisabilityBlock;
  temporaryIncapacityPeriods: TemporaryIncapacityPeriod[];
  sgkIncome: SgkIncomeRecord[];
  capitalValueDocuments: CapitalValueDocument[];
  careAndExpenses: CareExpensesBlock;
  priorPayments: PriorPayment[];
}

export interface WorkDeathDraft extends DraftBase {
  calculationType: "WORK_DEATH";
  deceasedEmployee: DeceasedEmployee;
  employment: EmploymentInfo;
  incomePeriods: IncomePeriod[];
  beneficiaries: Beneficiary[];
  supportRelations: SupportRelation[];
  liability: LiabilityBlock;
  sgkDeathIncomes: SgkDeathIncomeRecord[];
  capitalValueDocuments: CapitalValueDocument[];
  expenses: ExpenseItem[];
  priorPayments: PriorPayment[];
}

/**
 * WORK_INJURY / WORK_DEATH artık trafik taslaklarıyla aynı yapıdadır.
 * Eski WorkInjuryDraft / WorkDeathDraft tanımları kullanılmıyor (eski yarım yapı).
 */
export type CalculationDraft = TrafficInjuryDraft | TrafficDeathDraft;

export function isInjuryDraft(d: { calculationType?: unknown }): d is TrafficInjuryDraft {
  return d.calculationType === "TRAFFIC_INJURY" || d.calculationType === "WORK_INJURY" || d.calculationType === "SGK_RECOURSE_INJURY" || d.calculationType === "GUARANTEE_FUND_INJURY" || d.calculationType === "GUARANTEE_RECOURSE_INJURY" || d.calculationType === "MALPRACTICE_INJURY";
}

export function isDeathDraft(d: { calculationType?: unknown }): d is TrafficDeathDraft {
  return d.calculationType === "TRAFFIC_DEATH" || d.calculationType === "WORK_DEATH" || d.calculationType === "SGK_RECOURSE_DEATH" || d.calculationType === "GUARANTEE_FUND_DEATH" || d.calculationType === "GUARANTEE_RECOURSE_DEATH" || d.calculationType === "MALPRACTICE_DEATH";
}

export function isGuaranteeRecourseType(t: unknown): boolean {
  return t === "GUARANTEE_RECOURSE_INJURY" || t === "GUARANTEE_RECOURSE_DEATH";
}

export function isWorkCalculationType(t: unknown): boolean {
  return t === "WORK_INJURY" || t === "WORK_DEATH" || t === "SGK_RECOURSE_INJURY" || t === "SGK_RECOURSE_DEATH";
}

/** Geriye uyumluluk alias */
export type CalculationDraftInput = CalculationDraft;

export type DraftSection = string;

export interface ValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface CalculationValidateResponse {
  valid: boolean;
  schemaVersion: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  completedSections: DraftSection[];
  missingSections: DraftSection[];
  message: string;
}

/** Poliçe limiti ve garame ayarı (ölüm). */
export interface DeathGarameSettings {
  /** Davada bu sigorta şirketi davalı mı? Varsayılan: evet. */
  insurerInCase?: boolean;
  /** Sigorta şirketi davada yokken yine de garame hesabı yapılsın mı? */
  forceGarame?: boolean;
  /** ZMTS: limit hangi tarihe göre otomatik gelsin. Varsayılan: kaza tarihi. */
  limitBasis?: "ACCIDENT" | "CALCULATION";
  /** Kişi başı (vefat) limit; boşsa ZMTS için tarihe göre otomatik. */
  personLimit?: number;
  /** Limit elle değiştirildiyse otomatik güncellenmez. */
  personLimitManual?: boolean;
}
