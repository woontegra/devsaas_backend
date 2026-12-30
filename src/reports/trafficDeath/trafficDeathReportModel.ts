import { isAgiDisabled, NO_AGI_REPORT_SENTENCE } from "../../calculations/incomeCore.js";
import { AGI_LAST_DATE } from "../../data/agi.js";
/**
 * TRAFFIC_DEATH rapor modeli.
 * Yalnızca hesap motorunun ürettiği sonucu ve girdideki kimlik alanlarını biçimler.
 * Pay, faiz, kusur, evlenme oranı ve tazminat burada yeniden hesaplanmaz.
 */
import { guaranteeRecourseConclusionItems } from "../guaranteeRecourseReport.js";
import { recourseClaimantIsInsurer, recourseClaimantName } from "../../calculations/guaranteeRecourse.js";
import { funeralAidExplainLines, psdOldLawNote, sgkExplainLines } from "../../calculations/psdRule.js";
import { deceasedFaultOldLawNote } from "../../calculations/trafficDeath/deceasedFaultNote.js";
import { isMalpracticeType, mapMalpracticeStrings } from "../malpracticeText.js";
import { foreignCurrencyNotes, mapCurrencyStrings, reportForeign } from "../foreignCurrencyText.js";
import { isRearingDeductionSkipped, resolveSupportStartAt18 } from "../../calculations/trafficDeath/supportPeriods/parseContext.js";
import type { PersonLifeProfile } from "../../calculations/trafficDeath/supportPeriods/personLifeTypes.js";
import type {
  TrafficDeathCalculationResult,
  TrafficDeathFutureClaimantRow,
  TrafficDeathProcessedClaimantRow,
} from "../../calculations/trafficDeath/types.js";
import { MARRIAGE_CHILD_RATE_POINTS } from "../../calculations/trafficDeath/marriageProbability.js";
import type { TrafficDeathDraft } from "../../calculations/types.js";
import {
  formatDateIso,
  formatKn8,
  formatMoney,
  formatPercent,
  formatTrhYmd,
} from "../trafficInjury/reportFormat.js";
import { calendarSpanYmd } from "../../calculations/trafficInjury/dateUtils.js";
import { responsiblePartyLabel } from "../../calculations/trafficDeathFaultRates.js";

const LIFE_TABLE_LABEL = "TRH 2010";
const formatDecimalYearsTr = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const SHARE_INTRO =
  "Yargıtay 17. Hukuk Dairesinin yerleşik içtihatları doğrultusunda, desteğin vefatından sonra geride kalan eş, anne, baba ve çocuklar yönünden destek payları hesaplanmaktadır. Bu yöntemde desteğin gelirinden 2 payın kendisine, 2 payın sağ kalan eşe, anne, baba ve çocukların her birine ise 1’er pay ayrılması esas alınmaktadır. Destek görenlerden birinin destek süresinin sona ermesi halinde pay dağılımı yeniden yapılmakta ve sonraki dönem için yeni destek oranları belirlenmektedir.";

const ROLE_LABEL: Record<string, string> = {
  DECEASED: "Müteveffa",
  SPOUSE: "Eş",
  MOTHER: "Anne",
  FATHER: "Baba",
  CHILD: "Çocuk",
  OTHER_ADULT: "Diğer",
};

const RELATION_LABEL: Record<string, string> = {
  spouse: "Eş",
  mother: "Anne",
  father: "Baba",
  child: "Çocuk",
  sibling: "Kardeş",
  other: "Diğer",
};

const INCOME_MODE_LABELS: Record<string, string> = {
  minWage: "Net asgari ücret",
  fixed: "Sabit net gelir",
  average: "Ortalama net gelir",
  coefficient: "Katsayı (asgari ücret × katsayı)",
  periods: "Dönem dönem ücret",
};

const EDUCATION_LABELS: Record<string, string> = {
  preschool: "Okul öncesi",
  primary: "İlkokul",
  middle: "Ortaokul",
  high: "Lise",
  university: "Üniversite",
  postgraduate: "Lisansüstü",
  graduate: "Mezun",
  not_in_education: "Öğrenim görmüyor",
  other: "Diğer (özel bakıma muhtaç)",
};

const MARITAL_LABELS: Record<string, string> = {
  MARRIED: "Evli",
  SINGLE: "Bekar",
  DIVORCED: "Dul",
};

const EMPLOYMENT_LABELS: Record<string, string> = {
  WORKING: "Çalışıyor",
  NOT_WORKING: "Çalışmıyor",
};

const FAULT_TYPE_LABELS: Record<string, string> = {
  INDIVIDUAL_DRIVER: "Gerçek Kişi Şoför",
  INDIVIDUAL_VEHICLE_OWNER: "Gerçek Kişi Araç Sahibi",
  CORPORATE_VEHICLE_OWNER: "Tüzel Kişi Araç Sahibi",
  EMPLOYER: "İşveren",
  SUBCONTRACTOR: "Alt İşveren / Taşeron",
  EMPLOYER_REPRESENTATIVE: "İşveren Yetkilisi / Diğer",
};

export interface ReportGrid {
  columns: string[];
  rows: string[][];
  /** Toplam satırları; tablonun sonunda kalın yazılır. */
  footer?: string[][];
}

export interface PeriodTables {
  /** Hak sahipleri 3'erli gruplanır; her grup aynı tarihlerle ayrı tablo. */
  tables: ReportGrid[];
  /** Tarih + gelir sütunu sayısı (hak sahibi sütunlarından önce). */
  incomeColumnCount: number;
}

export interface InsuranceSegmentLine {
  start: string;
  end: string;
  days: string;
  rate: string;
  interest: string;
}

export interface InsurancePaymentBlock {
  title: string;
  claimant: string;
  kind: string;
  principal: string;
  paymentDate: string;
  calculationDate: string;
  segments: InsuranceSegmentLine[];
  totalInterest: string;
  principalLine: string;
  updatedLine: string;
}

/** Garame: poliçe limitinin tazminat oranına göre paylaştırılması. */
export interface GarameReport {
  title: string;
  intro: string;
  grid: ReportGrid;
  /** "Hesap nasıl yapıldı?" adımları. */
  steps: string[];
  lines: string[];
}

export interface MarriageReport {
  applied: boolean;
  message: string | null;
  /** Her uygulanabilir hak sahibi için bir satır. */
  main: ReportGrid | null;
  summary: ReportGrid | null;
  /** Özet tablosunun altındaki tek satırlık matematiksel ifade, satır başına bir tane. */
  formulas: string[];
}

export interface TrafficDeathReportModel {
  titleLines: string[];
  metaRows: Array<[string, string]>;
  summary: string;
  deceasedRows: Array<[string, string]>;
  incomeRows: Array<[string, string]>;
  incomeNote: string;
  faultRows: Array<[string, string]>;
  deceasedFaultOldLawNote: string | null;
  claimantLives: ReportGrid;
  claimantSupport: ReportGrid;
  shareIntro: string;
  shareDistribution: ReportGrid;
  sharePercentages: ReportGrid;
  /** Yüzde esası seçiliyse yüzdesel tablo da gösterilir (pay esasında yalnız kesir). */
  showSharePercentages: boolean;
  /** Kesir ile yüzdenin farklı olduğu dönem varsa tablo altı notu (pay tabloları, 6.2, 7.2). */
  shareFractionNote: string | null;
  shareMethodNote: string;
  /** Kaza tarihi (ISO); SGK rücu PSD eski kanun notu için */
  eventDateIso: string;
  /** Kusurlu hak sahibi varsa zarar hesabı tablosunun altındaki açıklama. */
  claimantOwnFaultNote: string | null;
  processedShareNote: boolean;
  futureShareNote: boolean;
  processed: PeriodTables | null;
  processedEmpty: string | null;
  future: PeriodTables | null;
  futureEmpty: string | null;
  marriage: MarriageReport;
  insurance: InsurancePaymentBlock[];
  insuranceEmpty: string | null;
  /** Öğrenim bitiş tarihi girilmişse yetiştirme gideri tabloları. */
  educationExpensePast: ReportGrid | null;
  educationExpenseFuture: ReportGrid | null;
  /** İşleyecek dönem artış/iskonto oranı (%). */
  increaseRatePercent: number;
  educationExpenseSummary: ReportGrid | null;
  educationExpenseNote: string | null;
  /** Kazadan sonra doğan çocuk notları */
  bornAfterNotes: string[];
  lossCalculation: ReportGrid;
  lossInsurance: ReportGrid;
  /** Peşin sermaye değeri mahsubunun ara adımları (hak sahibi başına) */
  psdFormulas: string[];
  garame: GarameReport[];
  otherItems: Array<[string, string]> | null;
  /** Diğer kalem yoksa bölüm numarası atlanmaz. */
  conclusionTitle: string;
  /** Sigorta mahsup bölümünün başlığı (Güvence Hesabı dosyasında kasko yazılmaz) */
  insuranceHeading?: string;
  /** SGK rücu: SGK'nın ödedikleri ve faizi (yalnız SGK rücu ölüm dosyasında) */
  sgkRecourse?: import("../../calculations/sgkRecourse.js").SgkRecourseResult;
  sgkRecourseHeading?: string;
  guaranteeRecourse?: import("../../calculations/guaranteeRecourse.js").GuaranteeRecourseResult;
  guaranteeRecourseHeading?: string;
  finals: ReportGrid;
  closing: string;
  /** Sonuç: giriş cümlesi, numaralı kalemler ve kapanış. */
  conclusionLines: string[];
}

function isPersonLife(value: unknown): value is PersonLifeProfile {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PersonLifeProfile>;
  return typeof row.personId === "string" && typeof row.role === "string";
}

function calendarAge(entry: { years: number; months: number; days: number } | null | undefined): string {
  if (!entry) return "—";
  return `${entry.years} yıl ${entry.months} ay ${entry.days} gün`;
}

function todayTr(now = new Date()): string {
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${now.getFullYear()}`;
}

function moneyOperand(value: number): string {
  return value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ratePoint(value: number): string {
  return `%${value}`;
}

export const SHARE_FRACTION_NOTE = "Destekten çıkan çocuğun payı ana-babaya aktarılmadığından yüzdeler kesirlerden farklıdır.";

/** Pay esasında (varsayılan) yalnız kesir yazılır; yüzde esasında kesir ve yüzde birlikte. */
let showSharePercentages = false;

function shareCell(fraction: string | null | undefined, percentage: number | null | undefined): string {
  const frac = fraction?.trim() || "—";
  if (!showSharePercentages) return frac;
  if (percentage == null || !Number.isFinite(percentage)) return frac === "—" ? "—" : frac;
  const pct = Number.isInteger(percentage)
    ? `%${percentage}`
    : `%${percentage.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
  return `${frac} (${pct})`;
}

/** SGK rücu ölüm dosyasında davacı SGK'dır; hak sahipleri "Hak sahibi" olarak yazılır. */
let sgkRecourseReport = false;

function statusLabel(status: string | null | undefined): string {
  if (status === "PLAINTIFF") return sgkRecourseReport ? "Hak sahibi" : "Davacı";
  if (status === "OUT_OF_CASE") return "Dava Dışı";
  return "—";
}

function claimantLabel(name: string, relationLabel: string | null | undefined): string {
  const relation = relationLabel?.trim();
  return relation ? `${name} (${relation})` : name;
}

function periodRange(startDate: string, endDate: string): string {
  return `${formatDateIso(startDate)} – ${formatDateIso(endDate)}`;
}

interface ClaimantPeriodRow {
  startDate: string;
  endDate: string;
  claimantId: string;
  claimantName: string;
  claimantStatus: string | null;
  relationLabel: string;
  shareFraction: string;
  sharePercentage: number;
  periodDamage: number;
  phase?: "ACTIVE" | "PASSIVE";
}

/** Bir tabloda en çok bu kadar hak sahibi sütunu; fazlası aynı tarihlerle sonraki tabloya geçer. */
const CLAIMANTS_PER_TABLE = 3;

interface ShareLookup {
  periods: TrafficDeathCalculationResult["shareRatioPeriods"];
  synthetic: Array<{ key: string; header: string }>;
}

/**
 * Dönem tabloları: tarih ve gelir sütunlarının yanında her hak sahibi kendi sütununda
 * (pay + o kişinin tutarı), en altta kişi toplamları. Farazi çocukta yalnız pay yazılır.
 * Ekrandaki işlemiş / işleyecek dönem tablosuyla aynı düzendir.
 */
function buildPeriodTables<R extends ClaimantPeriodRow>(
  includeIds: ReadonlySet<string>,
  rows: R[],
  periodKey: (row: R) => string,
  incomeColumns: string[],
  incomeCells: (row: R) => string[],
  amountHeader: (label: string) => string,
  shareLookup: ShareLookup
): PeriodTables | null {
  if (rows.length === 0) return null;
  type Person = { id: string; label: string; synthetic: boolean };
  const persons: Person[] = [];
  const seen = new Set<string>();
  const order: string[] = [];
  const periods = new Map<string, { first: R; byClaimantId: Map<string, R> }>();
  const totals = new Map<string, number>();

  for (const row of rows) {
    const key = periodKey(row);
    let period = periods.get(key);
    if (!period) {
      period = { first: row, byClaimantId: new Map() };
      periods.set(key, period);
      order.push(key);
    }
    // Davacılar her zaman; dava dışı kişiler yalnız garame için hesaba girdiklerinde gösterilir.
    const shown =
      row.claimantStatus === "PLAINTIFF" || (row.claimantStatus === "OUT_OF_CASE" && includeIds.has(row.claimantId));
    if (!shown) continue;
    if (!seen.has(row.claimantId)) {
      seen.add(row.claimantId);
      persons.push({
        id: row.claimantId,
        label:
          claimantLabel(row.claimantName?.trim() || row.claimantId, row.relationLabel) +
          (row.claimantStatus === "OUT_OF_CASE" ? " · Dava dışı" : ""),
        synthetic: false,
      });
    }
    period.byClaimantId.set(row.claimantId, row);
    totals.set(row.claimantId, (totals.get(row.claimantId) ?? 0) + row.periodDamage);
  }

  const syntheticShare = (key: string, start: string): string => {
    const p = shareLookup.periods.find((sp) => sp.startDate <= start && start <= sp.endDate);
    const v = p?.shares[key]?.trim();
    if (!v || v === "—") return "—";
    const pct = p?.percentages[key]?.trim();
    return showSharePercentages && pct && pct !== "—" ? `${v} (${pct})` : v;
  };
  // Farazi çocuk: bu tablonun dönemlerinden birinde payı varsa sütun açılır (tutar yazılmaz).
  for (const syn of shareLookup.synthetic) {
    if (seen.has(syn.key)) continue;
    const hasShare = order.some((k) => syntheticShare(syn.key, periods.get(k)!.first.startDate) !== "—");
    if (hasShare) persons.push({ id: syn.key, label: syn.header, synthetic: true });
  }

  const phases = new Set(order.map((k) => periods.get(k)!.first.phase).filter(Boolean));
  const showPhases = phases.size > 1;
  const baseColumns = ["Başlangıç", "Bitiş", ...incomeColumns];

  const groups: Person[][] = [];
  for (let i = 0; i < persons.length; i += CLAIMANTS_PER_TABLE) groups.push(persons.slice(i, i + CLAIMANTS_PER_TABLE));
  if (groups.length === 0) groups.push([]);

  const tables: ReportGrid[] = groups.map((group) => {
    const columns = [...baseColumns, ...group.flatMap((p) => ["Pay", amountHeader(p.label)])];
    const tableRows: string[][] = [];
    let lastPhase: string | undefined;
    for (const key of order) {
      const period = periods.get(key)!;
      const phase = period.first.phase;
      if (showPhases && phase && phase !== lastPhase) {
        tableRows.push([phase === "PASSIVE" ? "Pasif Dönem" : "Aktif Dönem", ...columns.slice(1).map(() => "")]);
        lastPhase = phase;
      }
      const cells: string[] = [];
      for (const p of group) {
        if (p.synthetic) {
          cells.push(syntheticShare(p.id, period.first.startDate), "—");
          continue;
        }
        const cell = period.byClaimantId.get(p.id);
        cells.push(cell ? shareCell(cell.shareFraction, cell.sharePercentage) : "—", cell ? formatMoney(cell.periodDamage) : "—");
      }
      tableRows.push([
        formatDateIso(period.first.startDate),
        formatDateIso(period.first.endDate),
        ...incomeCells(period.first),
        ...cells,
      ]);
    }
    const footer =
      group.length > 0
        ? [
            [
              "Toplam",
              ...baseColumns.slice(1).map(() => ""),
              ...group.flatMap((p) => ["", p.synthetic ? "—" : formatMoney(totals.get(p.id) ?? 0)]),
            ],
          ]
        : undefined;
    return { columns, rows: tableRows, footer };
  });

  return { tables, incomeColumnCount: baseColumns.length };
}

function buildProcessed(
  rows: TrafficDeathProcessedClaimantRow[],
  includeIds: ReadonlySet<string>,
  shareLookup: ShareLookup
): PeriodTables | null {
  const agiCols = rows.some((r) => (r.incomeDetail?.agi ?? 0) > 0);
  const coefCol = agiCols && rows.some((r) => r.incomeDetail?.coefficient != null);
  return buildPeriodTables(
    includeIds,
    rows,
    (row) =>
      [row.startDate, row.endDate, row.dayCount, row.monthlyNetIncome, row.dailyNetIncome, row.periodIncome].join("|"),
    [
      "Gün Sayısı",
      // AGİ eklenen dönem varsa gelir bileşenleri: AGİ hariç net asgari ücret, katsayı, AGİ.
      ...(agiCols ? ["Net Asgari Ücret (AGİ hariç)", ...(coefCol ? ["Katsayı"] : []), "AGİ"] : []),
      "Aylık Net Gelir",
      "Günlük Net Gelir",
      "Dönem Geliri",
    ],
    (row) => {
      const d = row.incomeDetail;
      return [
        String(row.dayCount),
        ...(agiCols
          ? [
              d ? formatMoney(d.minWage) : "—",
              ...(coefCol ? [d?.coefficient != null ? d.coefficient.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : "—"] : []),
              d && d.agi > 0 ? formatMoney(d.agi) : "—",
            ]
          : []),
        formatMoney(row.monthlyNetIncome),
        formatMoney(row.dailyNetIncome),
        formatMoney(row.periodIncome),
      ];
    },
    (label) => `${label} İçin Dönem Geliri`,
    shareLookup
  );
}

function buildFuture(
  rows: TrafficDeathFutureClaimantRow[],
  includeIds: ReadonlySet<string>,
  shareLookup: ShareLookup,
  pct: number
): PeriodTables | null {
  return buildPeriodTables(
    includeIds,
    rows,
    (row) =>
      [row.startDate, row.endDate, row.dayCount, row.kn, row.discountFactor, row.dailyNetIncome, row.discountedIncome].join("|"),
    ["Gün Sayısı", `%${pct} Artış Çarpanı KN`, `%${pct} İskonto Çarpanı (1/KN)`, "Günlük Ücret", "İskontolu Dönem Geliri"],
    (row) => [
      String(row.dayCount),
      formatKn8(row.kn),
      formatKn8(row.discountFactor),
      formatMoney(row.dailyNetIncome),
      formatMoney(row.discountedIncome),
    ],
    (label) => `${label} İçin İskontolu Dönem Geliri`,
    shareLookup
  );
}

function positiveMoney(label: string, amount: number | null | undefined, target: Array<[string, string]>): void {
  if (amount == null || !Number.isFinite(amount) || amount === 0) return;
  target.push([label, formatMoney(amount)]);
}

export function trafficDeathReportFilename(draft: TrafficDeathDraft, ext: "docx" | "pdf" | "udf"): string {
  const raw = draft.common.internalFileName?.trim() || draft.deceased.fullName?.trim() || "hesap";
  const safe = raw
    .replace(/İ/g, "I")
    .replace(/ı/g, "i")
    .replace(/Ş/g, "S")
    .replace(/ş/g, "s")
    .replace(/Ğ/g, "G")
    .replace(/ğ/g, "g")
    .replace(/Ü/g, "U")
    .replace(/ü/g, "u")
    .replace(/Ö/g, "O")
    .replace(/ö/g, "o")
    .replace(/Ç/g, "C")
    .replace(/ç/g, "c")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
  const prefix =
    draft.calculationType === "SGK_RECOURSE_DEATH"
      ? "SGK_Rucu"
      : draft.calculationType === "GUARANTEE_FUND_DEATH"
        ? "Guvence_Hesabi"
        : draft.calculationType === "GUARANTEE_RECOURSE_DEATH"
          ? "Guvence_Rucu"
        : draft.calculationType === "WORK_DEATH"
          ? "Is_Kazasi"
          : draft.calculationType === "MALPRACTICE_DEATH"
            ? "Tibbi_Hata"
            : "Trafik_Kazasi";
  return `${prefix}_Destekten_Yoksun_Kalma_Raporu_${safe || "hesap"}.${ext}`;
}

export function buildTrafficDeathReportModel(
  draft: TrafficDeathDraft,
  result: TrafficDeathCalculationResult,
  now = new Date()
): TrafficDeathReportModel {
  sgkRecourseReport = draft.calculationType === "SGK_RECOURSE_DEATH" || draft.calculationType === "GUARANTEE_RECOURSE_DEATH";
  showSharePercentages = draft.shareMethod === "PERCENT";
  const isGr = draft.calculationType === "GUARANTEE_RECOURSE_DEATH";
  const shownIds = new Set(result.claimantLosses.map((c) => c.claimantId));
  const shareLookup: ShareLookup = {
    periods: result.shareRatioPeriods ?? [],
    synthetic: (result.columnKeys ?? []).filter((c) => c.synthetic).map((c) => ({ key: c.key, header: c.header })),
  };
  const withStatus = (row: { claimantName: string; relationLabel?: string | null; claimantStatus?: string | null }) =>
    claimantLabel(row.claimantName, row.relationLabel) + (row.claimantStatus === "OUT_OF_CASE" ? " · Dava dışı" : "");
  const lives = result.personLives.filter(isPersonLife);
  const deceasedLife = lives.find((life) => life.role === "DECEASED");
  const deceasedName = draft.deceased.fullName?.trim() || "—";
  const isSgk = draft.calculationType === "SGK_RECOURSE_DEATH";
  const isWork = draft.calculationType === "WORK_DEATH" || isSgk;
  const eventDate = formatDateIso(draft.common.eventDate);
  const calculationDate = formatDateIso(draft.common.calculationDate);

  const metaRows: Array<[string, string]> = [
    [
      "Hesaplama Türü",
      isSgk
        ? "SGK rücu (iş kazası nedeniyle destekten yoksun kalma)"
        : isGr
          ? `${recourseClaimantIsInsurer(draft.guaranteeRecourse) ? "Sigorta şirketi" : "Güvence Hesabı"} rücu (trafik kazası nedeniyle destekten yoksun kalma)`
          : `${isWork ? "İş kazası" : "Trafik kazası"} nedeniyle destekten yoksun kalma`,
    ],
    ["Kaza Tarihi", eventDate],
    ["Hesap Tarihi", calculationDate],
    ...(result.processedYearEndDate
      ? ([
          [
            "İşlemiş Dönem Sonu",
            `Hesap tarihindeki yılın asgari ücreti belli olduğundan işlemiş dönem ${formatDateIso(result.processedYearEndDate)} tarihine kadar hesaplanmıştır.`,
          ],
        ] as Array<[string, string]>)
      : []),
    ["Müteveffa", deceasedName],
    ...(draft.calculationType === "SGK_RECOURSE_DEATH" ? ([["Davacı", "Sosyal Güvenlik Kurumu (SGK)"]] as Array<[string, string]>) : []),
    ...(draft.calculationType === "GUARANTEE_FUND_DEATH" ? ([["Davalı", "Güvence Hesabı"]] as Array<[string, string]>) : []),
    ...(isGr ? ([["Davacı", recourseClaimantName(draft.guaranteeRecourse)]] as Array<[string, string]>) : []),
  ];
  const fileName = draft.common.internalFileName?.trim();
  if (fileName) metaRows.push(["Dosya / Hesap Adı", fileName]);
  const courtName = draft.common.courtName?.trim();
  if (courtName) metaRows.push(["Mahkeme", courtName]);
  const caseNumber = draft.common.caseNumber?.trim();
  if (caseNumber) metaRows.push(["Dosya No", caseNumber]);
  metaRows.push(["Rapor Tarihi", todayTr(now)]);

  // Bakiye ömür elle girildiyse (ör. yabancı ülke yaşam tablosu) raporda TRH 2010 yerine kaynağı yazılır.
  const deceasedManual = deceasedLife?.manualLife === true;
  const deceasedManualSource = deceasedLife?.manualLifeSource?.trim() || "kullanıcı tarafından girilen bakiye ömür";
  const anyClaimantManual = lives.some((l) => l.role !== "DECEASED" && l.manualLife === true);
  const lifeTableText = deceasedManual
    ? `müteveffa için ${deceasedManualSource}${anyClaimantManual ? ", hak sahipleri için tabloda belirtilen kaynaklar" : `, hak sahipleri için ${LIFE_TABLE_LABEL}`}`
    : anyClaimantManual
      ? `${LIFE_TABLE_LABEL} (bazı hak sahipleri için tabloda belirtilen kaynaklar)`
      : LIFE_TABLE_LABEL;
  const summary = deceasedManual || anyClaimantManual
    ? `${eventDate} tarihinde meydana gelen ${isWork ? "iş kazası" : "trafik kazası"} nedeniyle vefat eden ${deceasedName} yönünden destekten yoksun kalma tazminatı hesabı ${calculationDate} tarihi itibarıyla, bakiye ömür bakımından ${lifeTableText} esas alınarak yapılmıştır.`
    : `${eventDate} tarihinde meydana gelen ${isWork ? "iş kazası" : "trafik kazası"} nedeniyle vefat eden ${deceasedName} yönünden destekten yoksun kalma tazminatı hesabı ${calculationDate} tarihi itibarıyla, ${LIFE_TABLE_LABEL} yaşam tablosu esas alınarak yapılmıştır.`;

  const deceasedRows: Array<[string, string]> = [["Ad Soyad", deceasedName]];
  if (draft.deceased.birthDate) deceasedRows.push(["Doğum Tarihi", formatDateIso(draft.deceased.birthDate)]);
  deceasedRows.push(["Kaza Tarihi", eventDate], ["Hesap Tarihi", calculationDate]);
  if (draft.deceased.gender === "male" || draft.deceased.gender === "female") {
    deceasedRows.push(["Cinsiyet", draft.deceased.gender === "male" ? "Erkek" : "Kadın"]);
  }
  const marital = draft.deceasedFamilyInfo?.maritalStatus;
  if (marital && MARITAL_LABELS[marital]) deceasedRows.push(["Medeni Durum", MARITAL_LABELS[marital]]);
  const education = draft.deceasedFamilyInfo?.educationStatus;
  if (education) {
    const label = EDUCATION_LABELS[education] ?? education;
    const other = draft.deceasedFamilyInfo?.educationOtherDescription?.trim();
    deceasedRows.push(["Eğitim Durumu", education === "other" && other ? `${label} (${other})` : label]);
  }
  if (draft.employmentStatus && EMPLOYMENT_LABELS[draft.employmentStatus]) {
    deceasedRows.push(["Çalışma Durumu", EMPLOYMENT_LABELS[draft.employmentStatus]]);
  }
  const incomeMode = result.resolvedIncome.incomeMode;
  if (INCOME_MODE_LABELS[incomeMode]) deceasedRows.push(["Gelir Türü", INCOME_MODE_LABELS[incomeMode]]);
  deceasedRows.push(["Esas Alınan Gelir", formatMoney(result.resolvedIncome.monthlyNetAtEvent)]);
  if (deceasedLife?.ageAtAccident) {
    deceasedRows.push(["Kaza Tarihindeki Yaşı", calendarAge(deceasedLife.ageAtAccident)]);
  }
  if (deceasedLife?.remainingLifetime) {
    deceasedRows.push([
      "Bakiye Ömür",
      formatTrhYmd({
        year: deceasedLife.remainingLifetime.years,
        month: deceasedLife.remainingLifetime.months,
        day: deceasedLife.remainingLifetime.days,
      }),
    ]);
  }
  if (deceasedLife?.manualLife === true) {
    deceasedRows.push([
      "Bakiye Ömür Kaynağı",
      `${deceasedManualSource} esas alınarak ${formatDecimalYearsTr(deceasedLife.remainingLifetime.decimalYears)} yıl kabul edilmiştir (elle girildi).`,
    ]);
  }
  if (deceasedLife?.probableLifeEndDate) {
    deceasedRows.push(["Muhtemel Yaşam Sonu Tarihi", formatDateIso(deceasedLife.probableLifeEndDate)]);
  }
  if (result.passivePhaseStartDate) {
    deceasedRows.push([
      "Pasif Dönem Başlangıcı",
      `${formatDateIso(result.passivePhaseStartDate)} (${result.passivePhaseAge ?? 60} yaş)`,
    ]);
  }
  deceasedRows.push(
    ["Müteveffa Kusur Oranı", formatPercent(result.deceasedFaultRate)],
    ["Kullanılan Yaşam Tablosu", deceasedManual ? `Elle girildi: ${deceasedManualSource}` : LIFE_TABLE_LABEL]
  );

  const incomeRows: Array<[string, string]> = [
    ["Gelir türü", INCOME_MODE_LABELS[incomeMode] ?? incomeMode],
    ["Kaza tarihindeki aylık net gelir", formatMoney(result.resolvedIncome.monthlyNetAtEvent)],
    ["Hesap tarihindeki aylık net gelir", formatMoney(result.resolvedIncome.monthlyNetAtCalculation)],
    ["Hesap tarihindeki günlük net gelir", formatMoney(result.resolvedIncome.dailyNetAtCalculation)],
  ];
  if (result.resolvedIncome.eventDateMinWage != null && !result.foreignCurrency) {
    incomeRows.push(["Kaza tarihindeki asgari ücret", formatMoney(result.resolvedIncome.eventDateMinWage)]);
  }
  if (incomeMode === "periods") {
    const rows = [...(draft.accidentIncome?.wagePeriods ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate));
    rows.forEach((r, i) => {
      incomeRows.push([
        `${i + 1}. dönem`,
        result.foreignCurrency
          ? `${formatDateIso(r.startDate)} – ${formatDateIso(r.endDate)}: ${formatMoney(r.amount)} (net)`
          : `${formatDateIso(r.startDate)} – ${formatDateIso(r.endDate)}: ${formatMoney(r.amount)} (${r.amountKind === "gross" ? "brüt, nete çevrildi" : "net"})`,
      ]);
    });
    if (result.foreignCurrency) incomeRows.push(["Açıklama", "Girilen dönemlerde bu ücretler doğrudan kullanılmış; ilk dönemden önceki tarihlerde ilk dönemin, son dönemden sonra (işleyecek aktif dönem dahil) son dönemin tutarı sabit olarak kullanılmıştır. Pasif dönemde girilen pasif dönem aylık geliri esas alınmıştır."]);
    else incomeRows.push([
      "Açıklama",
      "Girilen dönemlerde bu ücretler doğrudan kullanılmış; girilmeyen tarihlerde ve son dönemden sonra son dönemin asgari ücrete oranı (katsayı) uygulanmıştır. Brüt tutarlar o ayın SGK primi, işsizlik primi, gelir vergisi ve damga vergisi düşülerek nete çevrilmiştir. 31.12.2021 ve öncesi dönemlerde tutarlar AGİ hariçtir; AGİ ayrıca eklenmiştir.",
    ]);
  }
  if (incomeMode === "coefficient") {
    const gross = draft.accidentIncome?.coefficientBasis === "GROSS";
    const k = draft.accidentIncome?.coefficientKnownWage;
    const m = draft.accidentIncome?.coefficientMinWage;
    if (k != null && m != null) {
      incomeRows.push([
        "Katsayı",
        `Bilinen ${gross ? "brüt" : "net"} ücret ${formatMoney(k)} / ${gross ? "brüt" : "net"} asgari ücret ${formatMoney(m)} = ${result.resolvedIncome.coefficient.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`,
      ]);
    }
    if (gross) {
      incomeRows.push([
        "Brütten nete",
        "Her dönemde brüt asgari ücret × katsayı ile brüt ücret bulunmuş; SGK primi, işsizlik primi, gelir vergisi ve damga vergisi düşülerek nete çevrilmiştir. 31.12.2021 ve öncesi dönemlerde net, asgari geçim indirimi hariçtir; AGİ ayrıca eklenmiştir.",
      ]);
    }
  }

  if (isAgiDisabled(draft.accidentIncome?.agiFamily) && !!draft.common.eventDate && draft.common.eventDate <= AGI_LAST_DATE) {
    for (const row of incomeRows) row[1] = row[1].replaceAll("AGİ ayrıca eklenmiştir", "AGİ eklenmemiştir");
    incomeRows.push(["AGİ", NO_AGI_REPORT_SENTENCE.replace("Zarar görenin", "Müteveffanın")]);
  }

  const faultRows: Array<[string, string]> = [["Müteveffa", formatPercent(result.deceasedFaultRate)]];
  for (const party of draft.responsibleParties ?? []) {
    faultRows.push([responsiblePartyLabel(party, draft.responsibleParties ?? [], FAULT_TYPE_LABELS), formatPercent(party.faultRatio)]);
  }
  if (typeof draft.externalFaultRate === "number" && Number.isFinite(draft.externalFaultRate)) {
    faultRows.push(["Dava Dışı Kusur", formatPercent(draft.externalFaultRate)]);
  }
  if (result.claimantOwnFault) {
    faultRows.push([`Hak sahibi ${result.claimantOwnFault.claimantName} (kendi kusuru)`, formatPercent(result.claimantOwnFault.rate)]);
  }

  const beneficiariesById = new Map(draft.beneficiaries.map((row) => [row.id, row]));
  const claimantLifeRows: string[][] = [];
  const claimantSupportRows: string[][] = [];
  const bornAfterNotes: string[] = [];
  const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  for (const life of lives) {
    if (life.role === "DECEASED") continue;
    const beneficiary = beneficiariesById.get(life.personId);
    const name = beneficiary?.fullName?.trim() || ROLE_LABEL[life.role] || life.personId;
    const relation = beneficiary ? RELATION_LABEL[beneficiary.relation] ?? beneficiary.relation : ROLE_LABEL[life.role] ?? life.role;
    const bornAfter = life.bornAfterAnchor === true;
    if (life.manualLife === true) {
      bornAfterNotes.push(
        `${name} için bakiye ömür, ${life.manualLifeSource?.trim() || "kullanıcı tarafından girilen değer"} esas alınarak ${formatDecimalYearsTr(life.remainingLifetime.decimalYears)} yıl kabul edilmiştir.`
      );
    }
    if (bornAfter) {
      bornAfterNotes.push(
        `${name}, kazadan (${eventDate}) ${dayDiff(draft.common.eventDate, life.birthDate)} gün sonra doğmuştur; doğum tarihinden itibaren pay hesabına girer.`
      );
    }
    claimantLifeRows.push([
      name,
      statusLabel(beneficiary?.claimantStatus),
      relation,
      formatDateIso(life.birthDate),
      bornAfter ? "Kazadan sonra doğdu" : calendarAge(life.ageAtAccident),
      calendarAge(calendarSpanYmd(life.birthDate, draft.common.calculationDate)),
      formatTrhYmd({
        year: life.remainingLifetime.years,
        month: life.remainingLifetime.months,
        day: life.remainingLifetime.days,
      }),
    ]);
    claimantSupportRows.push([
      claimantLabel(name, relation),
      bornAfter ? formatDateIso(life.birthDate) : eventDate,
      formatDateIso(life.supportEndDate),
      formatDateIso(life.effectiveSupportEndDate),
    ]);
  }

  // Tek tablo: her dönem bir satır, her kişi bir sütun (ekrandaki pay tablosu gibi).
  const shareColumns = [
    "Süre",
    ...result.columnKeys.map((column) => {
      const personName = beneficiariesById.get(column.key)?.fullName?.trim();
      return personName ? `${column.header} (${personName})` : column.header;
    }),
  ];
  // Yüzdenin kesirden farklı olduğu dönemler (çıkan çocuğun payı ana-babaya aktarılmaz).
  const differingShareRanges = result.shareRatioPeriods.filter((p) => p.fractionDiffers === true);
  const overlapsDiffering = (start: string, end: string) =>
    differingShareRanges.some((p) => start <= p.endDate && end >= p.startDate);
  const shareDistributionRows: string[][] = [];
  const sharePercentageRows: string[][] = [];
  for (const period of result.shareRatioPeriods) {
    const baseRange = `${formatDateIso(period.startDate)} – ${formatDateIso(period.endDate)}`;
    const periodText = period.label ?? period.note;
    const range = periodText ? `${baseRange} (${periodText})` : baseRange;
    shareDistributionRows.push([range, ...result.columnKeys.map((c) => period.shares[c.key]?.trim() || "—")]);
    sharePercentageRows.push([range, ...result.columnKeys.map((c) => period.percentages[c.key]?.trim() || "—")]);
  }

  const marriage = result.marriageProbability;
  const marriageApplied = Boolean(marriage && (marriage.spouseName || marriage.applied));
  const marriageEntries = marriageApplied && marriage ? [marriage] : [];
  const marriageReport: MarriageReport =
    marriageEntries.length > 0
      ? {
          applied: true,
          message: null,
          main: {
            columns: [
              "Hak Sahibi",
              "Hesap Tarihindeki Yaş",
              "Yaş Aralığı",
              "Baz Oran",
              "18 Yaş Altı Çocuk",
              "Çocuk İndirimi",
              "Nihai Oran",
            ],
            rows: marriageEntries.map((entry) => [
              `${entry.spouseName ?? "Eş"} (Eş)`,
              calendarAge(entry.spouseAgeYmd),
              entry.spouseAgeRangeKey ?? "—",
              ratePoint(entry.baseMarriageProbabilityRate),
              String(entry.under18ChildCount),
              ratePoint(entry.under18ChildCount * MARRIAGE_CHILD_RATE_POINTS),
              ratePoint(entry.finalMarriageProbabilityRate),
            ]),
          },
          summary: {
            columns: [
              "Baz Oran",
              "Çocuk Sayısı",
              "Çocuk Başına İndirim",
              "Toplam Çocuk İndirimi",
              "Nihai Evlenme İhtimali Oranı",
            ],
            rows: marriageEntries.map((entry) => [
              ratePoint(entry.baseMarriageProbabilityRate),
              String(entry.under18ChildCount),
              ratePoint(MARRIAGE_CHILD_RATE_POINTS),
              ratePoint(entry.under18ChildCount * MARRIAGE_CHILD_RATE_POINTS),
              ratePoint(entry.finalMarriageProbabilityRate),
            ]),
          },
          formulas: marriageEntries.map((entry) => {
            const nominal = entry.under18ChildCount * MARRIAGE_CHILD_RATE_POINTS;
            const floor = entry.baseMarriageProbabilityRate - nominal < 0 ? " (alt sınır %0)" : "";
            return `${ratePoint(entry.baseMarriageProbabilityRate)} − (${entry.under18ChildCount} × ${ratePoint(MARRIAGE_CHILD_RATE_POINTS)}) = ${ratePoint(entry.finalMarriageProbabilityRate)}${floor}`;
          }),
        }
      : {
          applied: false,
          message: "Evlenme ihtimali indirimi uygulanmamıştır.",
          main: null,
          summary: null,
          formulas: [],
        };

  const educationExpenseResult = result.educationExpenseDeduction;
  const educationReady =
    educationExpenseResult?.status === "READY" &&
    (educationExpenseResult.pastPeriods.length > 0 ||
      educationExpenseResult.futurePeriods.length > 0);

  const educationExpensePast: ReportGrid | null =
    educationReady && educationExpenseResult!.pastPeriods.length > 0
      ? {
          columns: [
            "Yıllar",
            "Asgari Ücret",
            "Günlük Ücret",
            "Gün",
            "Dönem Gideri",
            "Pay %",
            ...(educationExpenseResult!.father
              ? [`${educationExpenseResult!.father.claimantName} Yetiştirme Gideri`]
              : []),
            ...(educationExpenseResult!.mother
              ? [`${educationExpenseResult!.mother.claimantName} Yetiştirme Gideri`]
              : []),
          ],
          rows: educationExpenseResult!.pastPeriods.map((row) => [
            periodRange(row.startDate, row.endDate),
            formatMoney(row.netMinWage),
            formatMoney(row.dailyWage),
            String(row.dayCount),
            formatMoney(row.periodExpense),
            `%${Math.round(row.shareRate * 100)}`,
            ...(educationExpenseResult!.father ? [formatMoney(row.fatherRearingExpense)] : []),
            ...(educationExpenseResult!.mother ? [formatMoney(row.motherRearingExpense)] : []),
          ]),
          footer: [
            [
              "İŞLEMİŞ TOPLAM",
              "",
              "",
              "",
              formatMoney(educationExpenseResult!.pastPeriodExpenseTotal),
              "",
              ...(educationExpenseResult!.father
                ? [formatMoney(educationExpenseResult!.fatherPastTotal)]
                : []),
              ...(educationExpenseResult!.mother
                ? [formatMoney(educationExpenseResult!.motherPastTotal)]
                : []),
            ],
          ],
        }
      : null;

  const educationExpenseFuture: ReportGrid | null =
    educationReady && educationExpenseResult!.futurePeriods.length > 0
      ? {
          columns: [
            "Yıllar",
            "Gün",
            "Günlük Ücret",
            "KN",
            "1/KN",
            "Artırılmış Gider",
            "İskontolu Dönem Gideri",
            "Pay %",
            ...(educationExpenseResult!.father
              ? [`${educationExpenseResult!.father.claimantName} Yetiştirme Gideri`]
              : []),
            ...(educationExpenseResult!.mother
              ? [`${educationExpenseResult!.mother.claimantName} Yetiştirme Gideri`]
              : []),
          ],
          rows: educationExpenseResult!.futurePeriods.map((row) => [
            periodRange(row.startDate, row.endDate),
            String(row.dayCount),
            formatMoney(row.dailyWage),
            formatKn8(row.kn),
            formatKn8(row.discountFactor),
            formatMoney(row.increasedExpense),
            formatMoney(row.discountedExpense),
            `%${Math.round(row.shareRate * 100)}`,
            ...(educationExpenseResult!.father ? [formatMoney(row.fatherRearingExpense)] : []),
            ...(educationExpenseResult!.mother ? [formatMoney(row.motherRearingExpense)] : []),
          ]),
          footer: [
            [
              "İŞLEYECEK TOPLAM",
              "",
              "",
              "",
              "",
              "",
              formatMoney(educationExpenseResult!.futurePeriodExpenseTotal),
              "",
              ...(educationExpenseResult!.father
                ? [formatMoney(educationExpenseResult!.fatherFutureTotal)]
                : []),
              ...(educationExpenseResult!.mother
                ? [formatMoney(educationExpenseResult!.motherFutureTotal)]
                : []),
            ],
          ],
        }
      : null;

  const educationExpenseSummary: ReportGrid | null = educationReady
    ? {
        columns: [
          "Özet",
          ...(educationExpenseResult!.father
            ? [`${educationExpenseResult!.father.claimantName} Yetiştirme Gideri`]
            : []),
          ...(educationExpenseResult!.mother
            ? [`${educationExpenseResult!.mother.claimantName} Yetiştirme Gideri`]
            : []),
        ],
        rows: [
          [
            "İşlemiş Dönem",
            ...(educationExpenseResult!.father
              ? [formatMoney(educationExpenseResult!.fatherPastTotal)]
              : []),
            ...(educationExpenseResult!.mother
              ? [formatMoney(educationExpenseResult!.motherPastTotal)]
              : []),
          ],
          [
            "İşleyecek Dönem",
            ...(educationExpenseResult!.father
              ? [formatMoney(educationExpenseResult!.fatherFutureTotal)]
              : []),
            ...(educationExpenseResult!.mother
              ? [formatMoney(educationExpenseResult!.motherFutureTotal)]
              : []),
          ],
          [
            "Toplam",
            ...(educationExpenseResult!.father
              ? [formatMoney(educationExpenseResult!.fatherTotal)]
              : []),
            ...(educationExpenseResult!.mother
              ? [formatMoney(educationExpenseResult!.motherTotal)]
              : []),
          ],
        ],
      }
    : null;

  // Kaza tarihinde 18 yaş altı müteveffa için kullanıcı seçimleri (yalnız varsayılan değiştirildiyse yazılır).
  const supportStartAt18 = resolveSupportStartAt18(draft);
  const rearingSkipped = isRearingDeductionSkipped(draft);
  const childChoiceNote = [
    supportStartAt18
      ? `Müteveffanın ailesine desteği, 18 yaşını doldurduğu ${formatDateIso(supportStartAt18)} tarihinden itibaren hesaplanmış; bu tarihten önceki dönemde destek hesaplanmamıştır.`
      : null,
    rearingSkipped ? "Yetiştirme gideri tazminattan düşülmemiştir." : null,
    // Öğrenci için "18 yaşına kadar" seçildi ama 18 yaş kazadan önce geçmişse.
    !rearingSkipped &&
    draft.educationExpenseDeduction?.rearingEndAt18 === true &&
    ["preschool", "primary", "middle", "high", "university", "postgraduate"].includes(draft.deceasedFamilyInfo?.educationStatus ?? "") &&
    !result.educationExpenseDeduction
      ? "Yetiştirme giderinin 18 yaşını doldurduğu tarihte bittiği kabul edilmiş; bu tarih kazadan önce olduğundan yetiştirme gideri düşülmemiştir."
      : null,
    // "Diğer (özel bakıma muhtaç)" seçildiyse hesabı değiştirmeyen not.
    draft.deceasedFamilyInfo?.educationStatus === "other"
      ? "Özel bakıma muhtaç çocuğun destek olup olamayacağı dosyanın durumuna göre değerlendirilmelidir."
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  const educationExpenseNoteBase =
    educationReady
      ? [
          `Kaza: ${formatDateIso(educationExpenseResult!.startDate)} · Hesap: ${formatDateIso(educationExpenseResult!.calculationDate)} · ${educationExpenseResult!.endIsAge18 ? "18 yaşını doldurduğu tarih" : "Öğrenim bitiş"}: ${formatDateIso(educationExpenseResult!.endDate)}.`,
          educationExpensePast
            ? "İşlemiş dönem: tarihsel net asgari ücret / 30 × gün × %5 (anne ve baba ayrı)."
            : null,
          educationExpenseFuture
            ? `İşleyecek dönem: hesap tarihi net asgari ücreti baz alınarak %${result.increaseRatePercent ?? 10} artış / %${result.increaseRatePercent ?? 10} iskonto yöntemi${educationExpenseResult!.futureBaseNetMinWage != null ? ` (baz ${formatMoney(educationExpenseResult!.futureBaseNetMinWage)})` : ""}.`
            : null,
          "Yetiştirme gideri, müteveffa kusur indiriminden önce ilgili ebeveynin toplam zararından düşülmüştür.",
        ]
          .filter(Boolean)
          .join(" ")
      : educationExpenseResult?.status === "INVALID_RANGE"
        ? "Öğrenimin bitirileceği tarih kaza tarihinden önce olduğu için (veya kaza/hesap tarihi geçersiz) yetiştirme gideri hesaplanmamıştır."
        : null;
  const educationExpenseNote = [childChoiceNote, educationExpenseNoteBase].filter(Boolean).join(" ") || null;

  const insurance: InsurancePaymentBlock[] = result.claimantLosses.flatMap((row) => {
    const name = withStatus(row);
    const blocks = [
      ...(row.zmtsPaymentDetails ?? []).map((detail) => ({ kind: "ZMTS", detail })),
      ...(row.cascoPaymentDetails ?? []).map((detail) => ({ kind: "Kasko", detail })),
      ...(row.workPaymentDetails ?? []).map((detail) => ({ kind: "İş Kazası Sigortası", detail })),
    ];
    return blocks.map(({ kind, detail }) => ({
      title: `${kind} — ${name}`,
      claimant: name,
      kind,
      principal: formatMoney(detail.principal),
      paymentDate: formatDateIso(detail.paymentDate),
      calculationDate: formatDateIso(detail.calculationDate),
      segments: (detail.interestSegments ?? []).map((segment) => ({
        start: formatDateIso(segment.startDate),
        end: formatDateIso(segment.endDate),
        days: String(segment.calendarDayCount),
        rate: formatPercent(segment.annualRatePercent),
        interest: formatMoney(segment.interestAmount),
      })),
      totalInterest: `Toplam Faiz: ${moneyOperand(detail.legalInterestAmount)} TL`,
      principalLine: `Ana Ödeme: ${moneyOperand(detail.principal)} TL`,
      updatedLine: `Güncellenmiş Ödeme: ${moneyOperand(detail.updatedAmount)} TL`,
    }));
  });

  // Yetiştirme gideri varsa kusurdan önce düşüldüğü için ayrı sütun olarak gösterilir.
  const hasEducationColumn = result.claimantLosses.some((r) => (r.educationExpenseDeductionAmount ?? 0) > 0);
  const lossCalculationRows = result.claimantLosses.map((row) => [
    withStatus(row),
    formatMoney(row.processedLoss),
    formatMoney(row.futureLoss),
    formatMoney(row.totalLoss),
    ...(hasEducationColumn ? [formatMoney(row.educationExpenseDeductionAmount ?? 0)] : []),
    formatMoney(row.lossAfterDeceasedFault),
    formatMoney(row.lossAfterMarriageProbability),
  ]);
  const hasWorkPayments = (result.updatedWorkPaymentTotal ?? 0) > 0;
  const noCasco = draft.calculationType === "GUARANTEE_FUND_DEATH" || draft.calculationType === "GUARANTEE_RECOURSE_DEATH";
  const grInsurer = draft.calculationType === "GUARANTEE_RECOURSE_DEATH" && recourseClaimantIsInsurer(draft.guaranteeRecourse);
  const noZmtsColumn = isMalpracticeType(draft.calculationType);
  const lossInsuranceRows = result.claimantLosses.map((row) => [
    withStatus(row),
    formatMoney(row.capitalValueDeduction ?? 0),
    // Tıbbi Hata sayfasında ZMTS yoktur; sütun gösterilmez.
    ...(noZmtsColumn ? [] : [formatMoney(row.updatedZmtsPaymentAmount)]),
    ...(noCasco ? [] : [formatMoney(row.updatedCascoPaymentAmount)]),
    ...(hasWorkPayments ? [formatMoney(row.updatedWorkPaymentAmount ?? 0)] : []),
    row.lossAfterInsurancePayments == null ? "—" : formatMoney(row.lossAfterInsurancePayments),
  ]);

  const otherItems: Array<[string, string]> = [];
  positiveMoney("Ölüm öncesi tedavi giderleri (kusur sonrası)", result.deathExpenses.preDeathTreatment, otherItems);
  positiveMoney("Diğer ölüm öncesi giderler (kusur sonrası)", result.deathExpenses.otherExpenses, otherItems);
  const de = result.deathExpenses;
  if (de.funeralAidInfo && de.funeralAidRule) {
    positiveMoney("Cenaze giderleri (kusur sonrası)", de.funeralCostAfterFault ?? 0, otherItems);
    otherItems.push(["SGK cenaze ödeneği", formatMoney(de.funeralAidAmount ?? 0)]);
    for (const l of funeralAidExplainLines(de.funeralAidInfo, de.funeralAidRule, formatMoney)) otherItems.push([l, ""]);
    if ((de.funeralAidDeduction ?? 0) > 0) {
      otherItems.push(["Cenaze ödeneği mahsubu", `− ${formatMoney(de.funeralAidDeduction ?? 0)}`]);
      otherItems.push(["Cenaze giderleri (cenaze ödeneği sonrası)", formatMoney(de.funeralCost)]);
    }
  } else {
    positiveMoney("Cenaze giderleri (kusur sonrası)", de.funeralCost, otherItems);
  }
  for (const c of de.sgkCoveredExpenses ?? []) {
    otherItems.push([`${c.name} (SGK karşıladı, hesaba katılmadı)`, formatMoney(c.amount)]);
  }
  if ((result.deathExpenses.grossTotal ?? 0) > 0 || result.deathExpenses.total > 0) {
    const rate = result.deceasedFaultRate;
    const included = Math.round((100 - Math.max(0, Math.min(100, rate))) * 100) / 100;
    const rateLabel = Number.isInteger(rate) ? String(rate) : rate.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    const includedLabel = Number.isInteger(included)
      ? String(included)
      : included.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    otherItems.push([
      "Kusur uygulaması",
      `Müteveffanın %${rateLabel} kusur oranı düşülerek giderlerin %${includedLabel}'i hesaplamaya dahil edilmiştir.`,
    ]);
  }
  positiveMoney("Peşin sermaye değeri mahsubu", result.psdDeductibleAfterFault, otherItems);

  const ratio4 = (r: number) => r.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const garame: GarameReport[] = (["zmts", "casco", "work"] as const).flatMap((kind) => {
    const maybe = result.garameResponsibilityShares?.[kind];
    if (!maybe || maybe.shares.length === 0) return [];
    const group = maybe;
    const company = kind === "zmts" ? "sigorta şirketi" : kind === "casco" ? "kasko şirketi" : "iş kazası sigorta şirketi";
    const exceeded = group.limitExceeded;
    const columns = [
      "Hak Sahibi",
      "Tazminat",
      ...(exceeded ? ["Oran"] : []),
      "Sigortanın Sorumlu Olduğu",
      "Yapılan Ödeme (güncel)",
      "Sigortadan İstenebilecek",
    ];
    const sum = (pick: (r: (typeof group.shares)[number]) => number) =>
      Math.round(group.shares.reduce((s, r) => s + pick(r), 0) * 100) / 100;
    return [
      {
        title: kind === "zmts" ? "ZMTS Garame Hesabı" : kind === "casco" ? "Kasko Garame Hesabı" : "İş Kazası Sigortası Garame Hesabı",
        intro: exceeded
          ? `Hak sahiplerinin toplam tazminatı ${formatMoney(group.totalCompensation)}, kişi başı poliçe limiti ${formatMoney(group.personLimit)} tutarını aştığından, ${company}nin sorumluluğu poliçe limiti ile sınırlı olarak her hak sahibinin tazminatının toplama oranına göre paylaştırılmıştır.`
          : `Hak sahiplerinin toplam tazminatı ${formatMoney(group.totalCompensation)}, kişi başı poliçe limiti ${formatMoney(group.personLimit)} tutarını aşmadığından ${company} zararın tamamından sorumludur.`,
        grid: {
          columns,
          rows: group.shares.map((r) => [
            `${claimantLabel(r.claimantName, r.relationLabel)} · ${statusLabel(r.claimantStatus)}`,
            formatMoney(r.compensation),
            ...(exceeded ? [ratio4(r.garameRatio)] : []),
            formatMoney(r.insurerShare),
            formatMoney(r.paidAmount),
            formatMoney(r.claimableFromInsurer),
          ]),
          footer: [
            [
              "TOPLAM",
              formatMoney(sum((r) => r.compensation)),
              ...(exceeded ? [ratio4(1)] : []),
              formatMoney(sum((r) => r.insurerShare)),
              formatMoney(sum((r) => r.paidAmount)),
              formatMoney(sum((r) => r.claimableFromInsurer)),
            ],
          ],
        },
        steps: [
          `1) Hak sahiplerinin tazminatları toplanır: ${group.shares.map((r) => moneyOperand(r.compensation)).join(" + ")} = ${formatMoney(group.totalCompensation)}`,
          ...group.shares.flatMap((r) => {
            const who = `${claimantLabel(r.claimantName, r.relationLabel)}${r.claimantStatus === "OUT_OF_CASE" ? " · Dava dışı" : ""}`;
            const last = `${exceeded ? 4 : 3}) Sigortadan istenebilecek = sorumlu olduğu − yapılan ödeme (yasal faizle hesap tarihine güncellenmiş): ${moneyOperand(r.insurerShare)} − ${moneyOperand(r.paidAmount)} = ${formatMoney(r.claimableFromInsurer)}`;
            return exceeded
              ? [
                  who,
                  `2) Oran = kendi tazminatı ÷ toplam tazminat: ${moneyOperand(r.compensation)} ÷ ${moneyOperand(group.totalCompensation)} = ${ratio4(r.garameRatio)}`,
                  `3) Sigortanın sorumlu olduğu = poliçe limiti × kendi tazminatı ÷ toplam tazminat: ${moneyOperand(group.personLimit)} × ${moneyOperand(r.compensation)} ÷ ${moneyOperand(group.totalCompensation)} = ${formatMoney(r.insurerShare)}`,
                  last,
                ]
              : [who, `2) Sigortanın sorumlu olduğu = kendi tazminatı: ${formatMoney(r.insurerShare)}`, last];
          }),
        ],
        lines: group.shares.map((r) => {
          const who = claimantLabel(r.claimantName, r.relationLabel);
          const paid = r.paidAmount > 0 ? `; yapılan ödeme düşüldükten sonra ${company}nden istenebilecek tutar ${formatMoney(r.claimableFromInsurer)}` : "";
          const others = group.insurerInCase ? " Zararın tamamından diğer davalılar müştereken ve müteselsilen sorumludur." : "";
          return `${who} için hesaplanan zarar ${formatMoney(r.compensation)}; ${company}nin bu zarardan sorumlu olduğu tutar ${formatMoney(r.insurerShare)}${paid}.${others}`;
        }),
      },
    ];
  });

  const finalRows = result.claimantLosses.map((row) => [
    row.claimantName,
    row.relationLabel || "—",
    statusLabel(row.claimantStatus),
    formatMoney(row.lossAfterInsurancePayments ?? row.lossAfterMarriageProbability),
  ]);
  if (result.totalAfterCapitalValue != null) {
    const appliedPsd =
      Math.round(((result.totalAfterClaimantInsurance ?? 0) - result.totalAfterCapitalValue) * 100) / 100;
    if (appliedPsd > 0) {
      finalRows.push(["Peşin sermaye değeri mahsubu", "—", "—", `-${formatMoney(appliedPsd)}`]);
    }
  } else if (result.priorPaymentsTotal > 0) {
    finalRows.push(["Önceki ödeme mahsubu", "—", "—", `-${formatMoney(result.priorPaymentsTotal)}`]);
  }
  if (result.deathExpenses.total > 0) {
    finalRows.push(["Ölüm ve cenaze giderleri", "—", "—", formatMoney(result.deathExpenses.total)]);
  }

  // Sonuç: her kalem ayrı numaralı madde; toplam yazılmaz.
  const conclusionItems: string[] = [];
  const faultText = `müteveffa kusuru (${formatPercent(result.deceasedFaultRate)}) düşüldükten sonra`;
  for (const row of result.claimantLosses) {
    // Sonuç maddelerine yalnız davacılar yazılır; dava dışı kişiler tablolarda ve garamede görünür.
    if (row.claimantStatus === "OUT_OF_CASE") continue;
    const relation = (row.relationLabel || "hak sahibi").toLocaleLowerCase("tr-TR");
    const who = sgkRecourseReport ? `Hak sahibi ${relation}` : `Davacı ${relation}`;
    conclusionItems.push(
      `${who} ${row.claimantName} için hesaplanan destekten yoksun kalma tazminatı ${formatMoney(row.lossAfterInsurancePayments ?? row.lossAfterMarriageProbability)},`
    );
  }
  if (result.totalAfterCapitalValue != null) {
    const appliedPsd =
      Math.round(((result.totalAfterClaimantInsurance ?? 0) - result.totalAfterCapitalValue) * 100) / 100;
    if (appliedPsd > 0) conclusionItems.push(`Hak sahibine bağlanmamış peşin sermaye değerinin mahsup edilen kısmı ${formatMoney(appliedPsd)},`);
  } else if (result.priorPaymentsTotal > 0) {
    conclusionItems.push(`Mahsup edilen önceki ödemeler ${formatMoney(result.priorPaymentsTotal)},`);
  }
  const expenseBlock = draft.deathExpenses;
  const preDeathName = expenseBlock?.preDeathTreatmentName?.trim() || "Ölüm öncesi tedavi gideri";
  const funeralName = expenseBlock?.funeralCostName?.trim() || "Cenaze gideri";
  if (result.deathExpenses.preDeathTreatment > 0) {
    conclusionItems.push(`${preDeathName}, ${faultText} ${formatMoney(result.deathExpenses.preDeathTreatment)},`);
  }
  if (result.deathExpenses.otherExpenses > 0) {
    conclusionItems.push(`Diğer ölüm öncesi giderler, ${faultText} ${formatMoney(result.deathExpenses.otherExpenses)},`);
  }
  if ((result.deathExpenses.funeralAidDeduction ?? 0) > 0) {
    conclusionItems.push(
      `${funeralName}, ${faultText} ${formatMoney(result.deathExpenses.funeralCostAfterFault ?? 0)}, SGK cenaze ödeneğinin ${formatMoney(result.deathExpenses.funeralAidDeduction ?? 0)}'lik kısmı düşüldükten sonra ${formatMoney(result.deathExpenses.funeralCost)},`
    );
  } else if (result.deathExpenses.funeralCost > 0) {
    conclusionItems.push(`${funeralName}, ${faultText} ${formatMoney(result.deathExpenses.funeralCost)},`);
  }
  // Garame: sigorta şirketinden istenebilecek tutarlar en altta.
  for (const kind of ["zmts", "casco", "work"] as const) {
    const group = result.garameResponsibilityShares?.[kind];
    if (!group) continue;
    const label = kind === "zmts" ? "ZMTS" : kind === "casco" ? "Kasko" : "İş kazası sigortası";
    const company = kind === "zmts" ? "sigorta şirketinden" : kind === "casco" ? "kasko şirketinden" : "iş kazası sigorta şirketinden";
    const parts = group.shares
      .filter((r) => r.claimantStatus !== "OUT_OF_CASE")
      .map((r) => `${(r.relationLabel || "hak sahibi").toLocaleLowerCase("tr-TR")} ${r.claimantName} için ${formatMoney(r.claimableFromInsurer)}`);
    if (parts.length > 0) conclusionItems.push(`${label} garame hesabına göre ${company} istenebilecek tutar: ${parts.join("; ")},`);
  }
  if (result.guaranteeRecourse) conclusionItems.push(...guaranteeRecourseConclusionItems(result.guaranteeRecourse));
  const conclusionLines = [
    `${formatDateIso(draft.common.eventDate)} kaza tarihi ve ${calculationDate} hesap tarihi esas alınarak yukarıda açıklanan şekilde yapılan hesaplamaya göre;`,
    ...conclusionItems.map((text, i) => `${i + 1}. ${text}`),
    "olarak hesaplanmıştır.",
  ];

  const model: TrafficDeathReportModel = {
    titleLines: [
      isSgk ? "SGK RÜCU — İŞ KAZASI NEDENİYLE" : isWork ? "İŞ KAZASI NEDENİYLE" : "TRAFİK KAZASI NEDENİYLE",
      "DESTEKTEN YOKSUN KALMA TAZMİNATI",
      "HESAP RAPORU",
    ],
    metaRows,
    summary,
    deceasedRows,
    incomeRows,
    incomeNote:
      "İşlemiş ve işleyecek dönem cetvellerindeki gelir tutarları, yukarıdaki gelir esası üzerinden hesap motorunun ürettiği dönem değerleridir.",
    faultRows,
    claimantLives: {
      columns: ["Hak Sahibi", "Durumu", "Yakınlık", "Doğum Tarihi", "Kaza Tarihindeki Yaş", "Hesap Tarihindeki Yaş", "Bakiye Ömür"],
      rows: claimantLifeRows,
    },
    claimantSupport: {
      columns: ["Hak Sahibi", "Destek Başlangıcı", "Destek Sonu", "Hesapta Esas Alınan Destek Sonu"],
      rows: claimantSupportRows,
    },
    bornAfterNotes,
    shareIntro: SHARE_INTRO,
    shareDistribution: {
      columns: shareColumns,
      rows: shareDistributionRows,
    },
    sharePercentages: {
      columns: shareColumns,
      rows: sharePercentageRows,
    },
    showSharePercentages,
    shareFractionNote: showSharePercentages && differingShareRanges.length > 0 ? SHARE_FRACTION_NOTE : null,
    eventDateIso: draft.common.eventDate,
    deceasedFaultOldLawNote: deceasedFaultOldLawNote(draft.common.eventDate, result.deceasedFaultRate, draft.calculationType),
    claimantOwnFaultNote: result.claimantOwnFault
      ? result.claimantOwnFault.applyToAll
        ? `Hak sahibinin kendi kusuru (${result.claimantOwnFault.claimantName}, ${formatPercent(result.claimantOwnFault.rate)}), müteveffa kusuruyla birlikte tüm hak sahiplerinin zararından düşülmüştür.`
        : `Hak sahibinin kendi kusuru (${result.claimantOwnFault.claimantName}, ${formatPercent(result.claimantOwnFault.rate)}), müteveffa kusuruyla birlikte yalnız bu hak sahibinin zararından düşülmüştür.`
      : null,
    shareMethodNote:
      draft.shareMethod === "PERCENT"
        ? "Paylar yüzde esasına göre hesaplanmıştır."
        : "Paylar pay esasına göre, tablodaki kesirlerle hesaplanmıştır.",
    processedShareNote: result.processedPeriods.some((r) => overlapsDiffering(r.startDate, r.endDate)),
    futureShareNote: result.futurePeriods.some((r) => overlapsDiffering(r.startDate, r.endDate)),
    processed: buildProcessed(result.processedPeriods, shownIds, shareLookup),
    processedEmpty: result.processedPeriods.length === 0 ? "İşlemiş dönem satırı yok." : null,
    future: buildFuture(result.futurePeriods, shownIds, shareLookup, result.increaseRatePercent ?? 10),
    futureEmpty: result.futurePeriods.length === 0 ? "İşleyecek dönem satırı yok." : null,
    marriage: marriageReport,
    insurance,
    insuranceEmpty:
      insurance.length === 0
        ? noCasco
          ? `Hak sahibine bağlı ${grInsurer ? "sigorta şirketi" : "Güvence Hesabı"} ödemesi bulunmamaktadır.`
          : isMalpracticeType(draft.calculationType)
            ? "Hak sahibine bağlı mesleki sorumluluk sigortası ödemesi bulunmamaktadır."
            : "Hak sahibine bağlı ZMTS veya kasko ödemesi bulunmamaktadır."
        : null,
    insuranceHeading: isMalpracticeType(draft.calculationType) ? "9. MESLEKİ SORUMLULUK SİGORTASI MAHSUP HESABI" : noCasco ? (grInsurer ? "9. SİGORTA ŞİRKETİ ÖDEMELERİ MAHSUP HESABI" : "9. GÜVENCE HESABI ÖDEMELERİ MAHSUP HESABI") : "9. SİGORTA VE KASKO MAHSUP HESABI",
    educationExpensePast,
    educationExpenseFuture,
    increaseRatePercent: result.increaseRatePercent ?? 10,
    educationExpenseSummary,
    educationExpenseNote,
    lossCalculation: {
      columns: [
        "Hak Sahibi",
        "İşlemiş",
        "İşleyecek",
        "Toplam",
        ...(hasEducationColumn ? ["Yetiştirme Gideri"] : []),
        "Kusur Sonrası",
        "Evlenme İndirimi Sonrası",
      ],
      rows: lossCalculationRows,
      footer: [
        [
          "TOPLAM",
          "",
          "",
          "",
          ...(hasEducationColumn ? [formatMoney(result.educationExpenseDeductionTotal ?? 0)] : []),
          formatMoney(result.totalAfterFault),
          formatMoney(result.totalAfterMarriageProbability ?? result.totalAfterFault),
        ],
      ],
    },
    psdFormulas: result.psdRule
      ? result.claimantLosses
          .filter((r) => (r.capitalValueAmount ?? 0) > 0)
          .flatMap((r) => [
            `${withStatus(r)} — ilk peşin sermaye değeri ${formatMoney(r.capitalValueAmount ?? 0)}:`,
            ...sgkExplainLines(r.capitalValueAmount ?? 0, r.capitalValueFaultApplied ?? 0, result.psdRule!, formatMoney),
          ])
          .concat(
            result.claimantLosses.some((r) => (r.capitalValueAmount ?? 0) > 0) && psdOldLawNote(draft.common.eventDate, result.psdRule)
              ? [psdOldLawNote(draft.common.eventDate, result.psdRule)!]
              : []
          )
      : [],
    lossInsurance: {
      columns: [
        "Hak Sahibi",
        "Peşin Sermaye Değeri (mahsup edilen)",
        ...(noZmtsColumn ? [] : [noCasco && !grInsurer ? "Güvence Hesabından Ödenen" : "Sigorta Şirketinden Ödenen"]),
        ...(noCasco ? [] : ["Kasko Şirketinden Ödenen"]),
        ...(hasWorkPayments ? ["İş Kazası Sigortasından Ödenen"] : []),
        "Mahsup Sonrası Kalan Zarar",
      ],
      rows: lossInsuranceRows,
      footer: [
        [
          "TOPLAM",
          formatMoney(
            Math.round(result.claimantLosses.reduce((s, r) => s + (r.capitalValueDeduction ?? 0), 0) * 100) / 100
          ),
          ...(noZmtsColumn ? [] : [formatMoney(result.updatedZmtsPaymentTotal)]),
          ...(noCasco ? [] : [formatMoney(result.updatedCascoPaymentTotal)]),
          ...(hasWorkPayments ? [formatMoney(result.updatedWorkPaymentTotal ?? 0)] : []),
          formatMoney(result.totalAfterClaimantInsurance),
        ],
      ],
    },
    garame,
    otherItems: otherItems.length > 0 ? otherItems : null,
    conclusionTitle: result.sgkRecourse || result.guaranteeRecourse
      ? otherItems.length > 0
        ? "13. SONUÇ"
        : "12. SONUÇ"
      : otherItems.length > 0
        ? "12. SONUÇ"
        : "11. SONUÇ",
    ...(result.sgkRecourse
      ? {
          sgkRecourse: result.sgkRecourse,
          sgkRecourseHeading: otherItems.length > 0 ? "12. SGK'NIN ÖDEDİKLERİ VE FAİZ" : "11. SGK'NIN ÖDEDİKLERİ VE FAİZ",
        }
      : {}),
    ...(result.guaranteeRecourse
      ? {
          guaranteeRecourse: result.guaranteeRecourse,
          guaranteeRecourseHeading: `${otherItems.length > 0 ? "12" : "11"}. ${recourseClaimantIsInsurer(draft.guaranteeRecourse) ? "SİGORTA ŞİRKETİNİN" : "GÜVENCE HESABININ"} ÖDEDİKLERİ VE FAİZ`,
        }
      : {}),
    finals: {
      columns: ["Hak Sahibi / Kalem", "Yakınlık", "Durumu", "Tutar"],
      rows: finalRows,
    },
    conclusionLines,
    closing: `Yukarıda açıklanan hesaplama esasları ve indirimler doğrultusunda, ${calculationDate} tarihi itibarıyla hak sahiplerinin destekten yoksun kalma tazminatı yukarıdaki tabloda gösterildiği şekilde hesaplanmıştır.`,
  };
  // Tıbbi Hata sayfası: rapor aynı, yalnız kelimeler değişir (kaza → olay, davalı adları).
  const mappedModel = isMalpracticeType(draft.calculationType) ? mapMalpracticeStrings(model) : model;
  // Yabancı para birimiyle hesap: TL simgesi seçilen para birimine çevrilir, gelir notuna kur notu eklenir.
  const fx = reportForeign(draft);
  if (!fx) return mappedModel;
  const conv = mapCurrencyStrings(mappedModel, fx.symbol);
  const rawLimit = draft.zmtsGarame?.personLimit;
  const limitForeign = typeof rawLimit === "number" && rawLimit > 0 && fx.rate ? Math.round((rawLimit / fx.rate) * 100) / 100 : null;
  return { ...conv, incomeNote: [conv.incomeNote, ...foreignCurrencyNotes(fx, limitForeign)].join(" ") };
}
