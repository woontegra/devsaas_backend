import type { PersonLifeProfile } from "./personLifeTypes.js";

/** Destek payı aktör türleri */
export type SupportFactorKind =
  | "DECEASED"
  | "REAL_SPOUSE"
  | "REAL_CHILD"
  | "REAL_MOTHER"
  | "REAL_FATHER"
  | "PROBABLE_SPOUSE"
  | "PROBABLE_CHILD";

export interface SupportFactor {
  key: string;
  kind: SupportFactorKind;
  label: string;
  units: number;
  beneficiaryId?: string;
}

export type TimelineEventKind =
  | "DEATH"
  | "REARING_START"
  | "REARING_END"
  | "MILITARY_START"
  | "SUPPORT_START_18"
  | "MILITARY_END"
  | "PROBABLE_MARRIAGE"
  | "PROBABLE_CHILD_BIRTH"
  | "REAL_CHILD_BIRTH"
  | "PROBABLE_CHILD_EXIT"
  | "CHILD_SUPPORT_END"
  | "SPOUSE_SUPPORT_END"
  | "MOTHER_SUPPORT_END"
  | "FATHER_SUPPORT_END"
  | "DECEASED_PROBABLE_LIFE_END";

export interface TimelineEvent {
  date: string;
  kind: TimelineEventKind;
  factorKey?: string;
  label?: string;
}

export interface ShareEntry {
  baseUnits: number;
  transferredUnits: number;
  display: string;
  /** Pay Dağılımı tablosu — "2/6", "(1+1)/7" */
  fraction: string;
  rate: number;
  percentage: number;
  /** Hesapta kullanılan pay kesirdeki 2-1 düzeninden farklı (çıkan çocuğun payı ana-babaya aktarılmadığı için). */
  differsFromFraction?: boolean;
}

export interface SupportPeriod {
  startDate: string;
  endDate: string;
  label?: string;
  /** Hesap yapılan dönemde dönemin neden başladığını anlatan kısa açıklama (yalnız gösterim). */
  note?: string;
  /** İşlemiş (hesap tarihine kadar) / işleyecek (hesap tarihinden sonra) */
  periodType?: "PAST" | "FUTURE";
  supportActive: boolean;
  activeFactors: SupportFactor[];
  shares: Record<string, ShareEntry>;
}

export interface SupportPeriodMotorResult {
  periods: SupportPeriod[];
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
  personLives: PersonLifeProfile[];
  /** Farazi çocuğun doğumunda müteveffa veya eş 55 yaşını geçiyorsa ekranda gösterilecek bilgi (hesabı etkilemez). */
  probableChildAgeNotes?: ProbableChildAgeNote[];
  warnings: string[];
  errors: string[];
}

export interface ProbableChildAgeNote {
  order: number;
  /** Ekrandaki cümlenin başı, ör. "1. farazi çocuğun" veya "Farazi 2. çocuğun". */
  childLabel: string;
  birthDate: string;
  deceasedAge: number;
  /** Gerçek eşin yaşı; muhtemel eşin doğum tarihi bilinmediğinden muhtemel eşte null. */
  spouseAge: number | null;
  /** Kullanıcının 1. adımda değiştirebileceği seçimin adı. */
  controlLabel: string;
}

/**
 * Varsayımsal (farazi) aile planı — yalnız pay hesabı içindir.
 * SINGLE_FULL: bekar/çocuksuz; evlilik askerlik/öğrenim akışına göre, ardından 2 çocuk.
 * FROM_DEATH: evli veya dul; evlilik (varsa) ölümden 2 yıl sonra, çocuklar 2'şer yıl arayla.
 */
export interface ProbableFamilyPlan {
  mode: "SINGLE_FULL" | "FROM_DEATH";
  marriage: boolean;
  childKeys: string[];
}

export interface ParsedSupportContext {
  deathDate: string;
  calculationDate: string;
  deceasedBirthDate: string;
  deceasedGender: "male" | "female";
  deceasedEducation: string | null;
  deceasedProbableLifeEndDate: string | null;
  hasRealChildren: boolean;
  hasRealSpouse: boolean;
  generateProbableFamily: boolean;
  probableFamily: ProbableFamilyPlan | null;
  /** Eş çıktıktan sonra doğacak farazi çocuk yoksa da muhtemel eş girsin mi (seçimlik). */
  probableSpouseAfterExit: boolean;
  /** Eş çıkınca muhtemel eşle birlikte kaç farazi çocuk (0–2) */
  probableSpouseAfterExitChildCount: number;
  /** Farazi evlenme yaşı (18–40); null: bugünkü kural. */
  probableMarriageAge: number | null;
  /** Askerlik başlangıcı (dahil) — yalnız askerliğini yapmamış erkek müteveffa. */
  militaryStartDate: string | null;
  /** Askerlik bitişinden sonraki ilk gün (hariç sınır). */
  militaryEndExclusive: string | null;
  militaryDurationMonths: 6 | 12 | null;
  /** Yetiştirme (öğrenim) dönemi sonu. */
  rearingEndDate: string | null;
  isChildAtDeath: boolean;
  /** "18 yaşından başlat" seçiliyse 18. doğum günü; bu tarihten önce destek hesaplanmaz. */
  supportStartDate: string | null;
  realSpouse: {
    beneficiaryId: string;
    remarried: boolean;
    remarriageDate: string | null;
    probableLifeEndDate: string | null;
    effectiveSupportEndDate: string | null;
  } | null;
  realChildren: Array<{
    key: string;
    beneficiaryId: string;
    birthDate: string;
    gender: "male" | "female";
    supportEndDate: string | null;
    effectiveSupportEndDate: string | null;
    supportActiveAtDeath: boolean;
    /** Kazadan sonra doğdu: doğumda pay hesabına girer. */
    bornAfterDeath?: boolean;
  }>;
  realMother: {
    key: string;
    beneficiaryId: string;
    birthDate: string;
    probableLifeEndDate: string;
    supportEndDate: string;
  } | null;
  realFather: {
    key: string;
    beneficiaryId: string;
    birthDate: string;
    probableLifeEndDate: string;
    supportEndDate: string;
  } | null;
  personLives: PersonLifeProfile[];
}
