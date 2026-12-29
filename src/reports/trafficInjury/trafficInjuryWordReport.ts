import { isAgiDisabled, NO_AGI_REPORT_SENTENCE } from "../../calculations/incomeCore.js";
import { AGI_LAST_DATE } from "../../data/agi.js";
import { psdOldLawNote, sgkExplainLines } from "../../calculations/psdRule.js";
import { sgkClaimComparisonBlocks, sgkRecourseReportBlocks } from "../sgkRecourseReport.js";
import { guaranteeRecourseConclusionItems, guaranteeRecourseReportBlocks } from "../guaranteeRecourseReport.js";
import { recourseClaimantIsInsurer, recourseClaimantName } from "../../calculations/guaranteeRecourse.js";
import type { DefendantParty, DefendantType, IncomeMode, TrafficInjuryDraft } from "../../calculations/types.js";
import type { TrafficInjuryCalculationResult, TrafficInjuryPeriodRow, InsuranceDeductionGroup } from "../../calculations/trafficInjury/types.js";
import { computeEffectiveTemporaryRange } from "../../calculations/tempIncapacityPeriodUtils.js";
import { isGarameEnabled } from "../../calculations/trafficInjury/insuranceGarame.js";
import { RESPONSIBILITY_NOTE as _NOTE, type ReportBlock, type TableBlock } from "../trafficDeath/trafficDeathReportLayout.js";
import { renderReportBlocksToDocx } from "../trafficDeath/trafficDeathWordReport.js";
import { renderReportBlocksToPdf } from "../trafficDeath/trafficDeathPdfReport.js";
import { renderReportBlocksToUdf } from "../udf/udfReport.js";
import { isMalpracticeType, mapMalpracticeStrings } from "../malpracticeText.js";
import { foreignCurrencyNotes, mapCurrencyStrings, reportForeign } from "../foreignCurrencyText.js";
import {
  formatDateIso,
  formatDecimalYears,
  formatAgeYmd,
  formatKn8,
  formatMoney,
  formatMoneyPlain,
  formatPercent,
  formatReportTimestamp,
  formatTrhYmd,
} from "./reportFormat.js";

const RESPONSIBILITY_NOTE = _NOTE;
type Block = ReportBlock;
const heading = (text: string): Block => ({ kind: "heading", text });
const subheading = (text: string): Block => ({ kind: "subheading", text });
const bodyParagraph = (text: string, _opts?: { spacingAfter?: number }): Block => ({ kind: "paragraph", text });
const kvTable = (rows: Array<[string, string]>): Block => ({ kind: "kv", rows });
/** Tablo: ilk sütunlar sola, kalan sütunlar sağa hizalı. */
function dataTable(
  columns: string[],
  rows: string[][],
  totalRow?: string[],
  opts?: { alignRightFrom?: number; weights?: number[]; keepTogether?: boolean }
): TableBlock {
  return {
    kind: "table",
    grid: { columns, rows, ...(totalRow ? { footer: [totalRow] } : {}) },
    alignRightFrom: opts?.alignRightFrom ?? 1,
    weights: opts?.weights ?? columns.map(() => 1),
    ...(opts?.keepTogether ? { keepTogether: true } : {}),
  };
}

function injuryTypeLabel(t: string): string {
  if (t === "WORK_INJURY") return "İş Kazası Yaralanma";
  if (t === "SGK_RECOURSE_INJURY") return "SGK Rücu Yaralanma";
  if (t === "GUARANTEE_FUND_INJURY") return "Güvence Hesabı Yaralanma";
  if (t === "GUARANTEE_RECOURSE_INJURY") return "Güvence Hesabı / Sigorta Rücu Yaralanma";
  if (t === "MALPRACTICE_INJURY") return "Tıbbi Hata Yaralanma";
  return "Trafik Kazası Yaralanma";
}

const DEFENDANT_LABELS: Record<DefendantType, string> = {
  INDIVIDUAL_DRIVER: "Gerçek Kişi Şoför",
  INDIVIDUAL_VEHICLE_OWNER: "Gerçek Kişi Araç Sahibi",
  CORPORATE_VEHICLE_OWNER: "Tüzel Kişi Araç Sahibi",
  COMPULSORY_TRAFFIC_INSURER: "Zorunlu Trafik Sigortacısı",
  CASCO_INSURER: "Kasko Sigortacısı",
  EMPLOYER: "İşveren",
  SUBCONTRACTOR: "Alt İşveren / Taşeron",
  EMPLOYER_REPRESENTATIVE: "İşveren Yetkilisi / Diğer",
  WORK_ACCIDENT_INSURER: "İş Kazası Sigortası",
};

const INCOME_MODE_LABELS: Record<IncomeMode, string> = {
  minWage: "Net asgari ücret",
  fixed: "Sabit net gelir",
  average: "Ortalama net gelir",
  coefficient: "Katsayı (asgari ücret × katsayı)",
  periods: "Dönem dönem ücret",
};

function defendantDisplayName(d: DefendantParty, guarantee = false): string {
  const typeLabel = guarantee && d.type === "COMPULSORY_TRAFFIC_INSURER" ? "Güvence Hesabı" : DEFENDANT_LABELS[d.type] ?? d.type;
  const name =
    d.organizationName?.trim() ||
    [d.firstName, d.lastName].filter(Boolean).join(" ").trim() ||
    "—";
  // Güvence Hesabı zorunlu trafik sigortası yerine davalıdır; parantezde sigorta türü yazılmaz.
  if (name.toLocaleLowerCase("tr-TR") === "güvence hesabı") return name;
  return `${name} (${typeLabel})`;
}

function plaintiffName(draft: TrafficInjuryDraft): string {
  const p = draft.parties.plaintiff;
  return [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || "—";
}

function genderLabel(g: string): string {
  if (g === "FEMALE") return "Kadın";
  if (g === "MALE") return "Erkek";
  return "—";
}

function tempPeriodsSummary(draft: TrafficInjuryDraft): string {
  if (draft.temporaryIncapacityIgnoreGaps === true) {
    const effective = computeEffectiveTemporaryRange(draft.temporaryIncapacityPeriods);
    if (effective) {
      return `${formatDateIso(effective.startDate)} – ${formatDateIso(effective.endDate)} (dönemler arası boşluk kesintisiz kabul edilmiştir)`;
    }
  }
  const filled = draft.temporaryIncapacityPeriods.filter((p) => p.startDate && p.endDate);
  if (filled.length === 0) return "Geçici iş göremezlik dönemi girilmemiştir.";
  return filled
    .map((p) => `${formatDateIso(p.startDate)} – ${formatDateIso(p.endDate)}`)
    .join("; ");
}

function incomeMethodDescription(draft: TrafficInjuryDraft, result: TrafficInjuryCalculationResult): string {
  const mode = result.resolvedIncome.incomeMode;
  const label = INCOME_MODE_LABELS[mode] ?? mode;
  const lines = [label];
  if (mode === "fixed" && draft.accidentIncome.fixedAmount != null) {
    lines.push(`Beyan edilen sabit aylık net: ${formatMoney(draft.accidentIncome.fixedAmount)}`);
  }
  if (mode === "coefficient") {
    const k = draft.accidentIncome.coefficientKnownWage;
    const m = draft.accidentIncome.coefficientMinWage;
    const gross = draft.accidentIncome.coefficientBasis === "GROSS";
    if (k != null && m != null) {
      lines.push(
        `Bilinen ${gross ? "brüt" : "net"} ücret ${formatMoney(k)} / ${gross ? "brüt" : "net"} asgari ücret ${formatMoney(m)} = katsayı ${result.resolvedIncome.coefficient.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`
      );
    }
    if (gross) {
      lines.push(
        "Her dönemde brüt asgari ücret × katsayı ile brüt ücret bulunmuş; SGK primi, işsizlik primi, gelir vergisi ve damga vergisi düşülerek nete çevrilmiştir. 31.12.2021 ve öncesi dönemlerde net, asgari geçim indirimi hariçtir; AGİ ayrıca eklenmiştir"
      );
    }
  }
  if (mode === "periods") {
    for (const r of [...(draft.accidentIncome.wagePeriods ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
      lines.push(
        result.foreignCurrency
          ? `${formatDateIso(r.startDate)} – ${formatDateIso(r.endDate)}: ${formatMoney(r.amount)} (net)`
          : `${formatDateIso(r.startDate)} – ${formatDateIso(r.endDate)}: ${formatMoney(r.amount)} (${r.amountKind === "gross" ? "brüt, nete çevrildi" : "net"})`
      );
    }
    if (result.foreignCurrency) lines.push("Girilen dönemlerde bu ücretler doğrudan kullanılmış; ilk dönemden önceki tarihlerde ilk dönemin, son dönemden sonra (işleyecek aktif dönem dahil) son dönemin tutarı sabit olarak kullanılmıştır. Pasif dönemde girilen pasif dönem aylık geliri esas alınmıştır");
    else lines.push(
      "Girilen dönemlerde bu ücretler doğrudan kullanılmış; girilmeyen tarihlerde ve son dönemden sonra son dönemin asgari ücrete oranı (katsayı) uygulanmıştır. Brüt tutarlar o ayın SGK primi, işsizlik primi, gelir vergisi ve damga vergisi düşülerek nete çevrilmiştir. 31.12.2021 ve öncesi dönemlerde tutarlar AGİ hariçtir; AGİ ayrıca eklenmiştir"
    );
  }
  if (mode === "average" && draft.accidentIncome.averageNetResult != null) {
    lines.push(`Hesaplanan ortalama aylık net: ${formatMoney(draft.accidentIncome.averageNetResult)}`);
  }
  const noAgi = isAgiDisabled(draft.accidentIncome.agiFamily) && !!draft.common.eventDate && draft.common.eventDate <= AGI_LAST_DATE;
  if (noAgi) lines.push(NO_AGI_REPORT_SENTENCE.replace(/\.$/, ""));
  const text = lines.join(". ");
  return noAgi ? text.replaceAll("AGİ ayrıca eklenmiştir", "AGİ eklenmemiştir") : text;
}

function periodicWagesDescription(result: TrafficInjuryCalculationResult): string {
  const amounts = new Set<number>();
  if (result.resolvedIncome.monthlyNetAtEvent > 0) {
    amounts.add(result.resolvedIncome.monthlyNetAtEvent);
  }
  if (result.resolvedIncome.monthlyNetAtCalculation > 0) {
    amounts.add(result.resolvedIncome.monthlyNetAtCalculation);
  }
  for (const row of result.processedPeriods) {
    if (row.monthlyNetIncome > 0) amounts.add(row.monthlyNetIncome);
  }
  if (amounts.size === 0) return "—";
  return [...amounts]
    .sort((a, b) => a - b)
    .map((a) => formatMoney(a))
    .join("; ");
}

function coefficientDescription(result: TrafficInjuryCalculationResult): string {
  if (result.resolvedIncome.incomeMode === "periods")
    return result.foreignCurrency
      ? "Dönem dönem ücret; son dönemden sonrası son dönemin tutarı ile sabit devam eder."
      : "Dönem dönem ücret; son dönemden sonrası son dönemin asgari ücrete oranı ile devam eder.";
  const c = result.resolvedIncome.coefficient;
  if (c == null || !Number.isFinite(c) || Math.abs(c - 1) < 0.0001) {
    return "Asgari ücret üstü katsayı uygulanmamıştır.";
  }
  return `Kaza tarihindeki net asgari ücrete göre hesaplanan katsayı: ${c.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}. Hesap tarihindeki aylık net gelir bu katsayı ile kaza tarihi asgari ücret dönemine uyarlanmıştır.`;
}

function legalInterestDeductionBlock(title: string, group: InsuranceDeductionGroup): Block[] {
  if (group.rows.length === 0) return [];

  const blocks: Block[] = [
    subheading(title),
    bodyParagraph("Ana Para × Yasal Faiz Oranı × Gün Sayısı / 36500 = Faiz", { spacingAfter: 80 }),
  ];

  group.rows.forEach((row, index) => {
    blocks.push(
      bodyParagraph(`Ödeme ${index + 1}`, { spacingAfter: 60 }),
      kvTable([
        ["Ödeme tarihi", formatDateIso(row.paymentDate)],
        ["Hesap tarihi", formatDateIso(row.calculationDate)],
        ["Ana para", formatMoney(row.principalAmount)],
        ["Toplam gün", String(row.calendarDayCount)],
        ["Toplam faiz", formatMoney(row.interestAmount)],
        ["Faizli toplam", formatMoney(row.principalPlusInterest)],
      ])
    );

    if (row.interestSegments.length > 0) {
      blocks.push(
        dataTable(
          ["Dönem", "Oran", "Gün", "Segment faizi"],
          row.interestSegments.map((seg) => [
            `${formatDateIso(seg.startDate)} – ${formatDateIso(seg.endDate)}`,
            formatPercent(seg.annualRatePercent),
            String(seg.calendarDayCount),
            formatMoney(seg.interestAmount),
          ])
        )
      );
    }
  });

  blocks.push(
    kvTable([
      ["Ana para toplamı", formatMoney(group.principalTotal)],
      ["Faiz toplamı", formatMoney(group.interestTotal)],
      ["Mahsup toplamı", formatMoney(group.deductionTotal)],
    ])
  );

  return blocks;
}

/** Sonuç: her kalem ayrı numaralı madde; toplam yazılmaz. */
function buildConclusionBlocks(draft: TrafficInjuryDraft, result: TrafficInjuryCalculationResult): Block[] {
  const c = draft.common;
  const who =
    draft.calculationType === "SGK_RECOURSE_INJURY" ? "dava dışı işçi" : draft.calculationType === "GUARANTEE_RECOURSE_INJURY" ? "dava dışı zarar gören" : "davacı";
  const fault = `${who} kusuru (${formatPercent(result.injuredFaultRate)}) düşüldükten sonra`;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const items: string[] = [];

  let temp = `Geçici iş göremezlik zararı ${formatMoney(result.temporaryIncapacityTotal)} olup, ${fault} ${formatMoney(result.temporaryIncapacityAfterFault)}`;
  if ((result.socialAidApplied ?? 0) > 0) {
    temp += `, sosyal yardım ödeneğinin ${formatMoney(result.socialAidApplied ?? 0)}'lik kısmı düşüldükten sonra ${formatMoney(result.temporaryIncapacityAfterSocialAid ?? 0)}`;
  }
  items.push(`${temp},`);
  items.push(`İşlemiş dönem sürekli iş göremezlik zararı ${formatMoney(result.processedPermanentTotal)},`);
  items.push(`İşleyecek dönem sürekli iş göremezlik zararı ${formatMoney(result.futurePermanentTotal)},`);
  const n = items.length;
  items.push(`Sürekli iş göremezlik zararı (${n - 1}+${n}), ${fault} ${formatMoney(result.permanentAfterFault)},`);

  let maluliyet = result.permanentAfterFault;
  const psd = result.psdDeductibleAfterFault ?? 0;
  if (psd > 0) {
    maluliyet = result.permanentAfterPSD ?? r2(maluliyet - psd);
    items.push(`Peşin sermaye değerinin ${formatMoney(psd)}'lik kısmı düşüldükten sonra sürekli iş göremezlik zararı ${formatMoney(maluliyet)},`);
  }
  const zmts = result.insuranceDeductions.zmts.deductionTotal;
  const casco = result.insuranceDeductions.casco.deductionTotal;
  const work = result.insuranceDeductions.work?.deductionTotal ?? 0;
  if (zmts > 0) {
    maluliyet = casco > 0 || work > 0 ? r2(maluliyet - zmts) : result.permanentAfterInsurance ?? r2(maluliyet - zmts);
    items.push(`ZMTS ödemesinin yasal faizli tutarı ${formatMoney(zmts)} düşüldükten sonra sürekli iş göremezlik zararı ${formatMoney(maluliyet)},`);
  }
  if (casco > 0) {
    maluliyet = work > 0 ? r2(maluliyet - casco) : result.permanentAfterInsurance ?? r2(maluliyet - casco);
    items.push(`Kasko ödemesinin yasal faizli tutarı ${formatMoney(casco)} düşüldükten sonra sürekli iş göremezlik zararı ${formatMoney(maluliyet)},`);
  }
  if (work > 0) {
    maluliyet = result.permanentAfterInsurance ?? r2(maluliyet - work);
    items.push(`İş kazası sigortası ödemesinin yasal faizli tutarı ${formatMoney(work)} düşüldükten sonra sürekli iş göremezlik zararı ${formatMoney(maluliyet)},`);
  }
  if (result.caregiver) {
    items.push(`Bakıcı gideri ${formatMoney(result.caregiverTotal)} olup, ${fault} ${formatMoney(result.caregiverAfterFault)},`);
  }
  for (const r of result.otherExpenses ?? []) {
    items.push(`${otherExpenseTitle(r.kind, r.name)} ${formatMoney(r.amount)} olup, ${fault} ${formatMoney(r.afterFault)},`);
  }
  if (result.zmtsLimitCheck) {
    const z = result.zmtsLimitCheck;
    items.push(
      `ZMTS kişi başı limiti ${formatMoney(z.limit)} olup, ${z.temporaryInLimit ? "geçici ve sürekli iş göremezlik zararı toplamına" : "sürekli iş göremezlik zararına"} göre ${z.temporaryInLimit ? "sigortadan istenebilecek tutar" : "limit içinde kalan tutar"} ${formatMoney(z.claimableFromInsurer)}${!z.temporaryInLimit && z.temporaryOutsideLimit > 0 ? `, geçici iş göremezlik zararı (${formatMoney(z.temporaryOutsideLimit)}) limitle karşılaştırılmamış` : ""},`
    );
  }
  if (result.guaranteeRecourse) items.push(...guaranteeRecourseConclusionItems(result.guaranteeRecourse));

  const lines: Block[] = [
    bodyParagraph(
      `${formatDateIso(c.eventDate)} kaza tarihi ve ${formatDateIso(c.calculationDate)} hesap tarihi esas alınarak yukarıda açıklanan şekilde yapılan hesaplamaya göre;`
    ),
    ...items.map((text, i) => bodyParagraph(`${i + 1}. ${text}`)),
    bodyParagraph("olarak hesaplanmıştır."),
  ];
  // Sonuç maddeleri sayfaya sığıyorsa bölünmeden aynı sayfada kalır.
  return [{ kind: "group", blocks: lines }];
}

/** 105 gün → "3,5 ay"; 46 gün → "1 ay 16 gün" (1 ay = 30 gün) */
function formatCaregiverMonths(days: number): string {
  if (days % 15 === 0) return `${(days / 30).toLocaleString("tr-TR")} ay`;
  const m = Math.floor(days / 30);
  const d = days % 30;
  return m > 0 ? `${m} ay ${d} gün` : `${d} gün`;
}

function caregiverDurationText(result: TrafficInjuryCalculationResult): string {
  const c = result.caregiver;
  if (!c) return "—";
  const v = c.durationValue != null ? c.durationValue.toLocaleString("tr-TR") : "";
  if (c.durationType === "DAY") return `${v} gün`;
  if (c.durationType === "MONTH") return `${v} ay (1 ay = 30 gün)`;
  if (c.durationType === "LIFETIME") return "Ömür boyu (muhtemel ömür sonuna kadar)";
  return "Girilen tarih aralığı";
}

function caregiverSection(result: TrafficInjuryCalculationResult, who = "Davacı"): Block[] {
  const c = result.caregiver;
  if (!c) return [];
  const byMonth = c.durationType === "MONTH";
  const blocks: Block[] = [
    heading("9-A. Bakıcı Gideri"),
    kvTable([
      ["Bakım süresi", caregiverDurationText(result)],
      ["Başlangıç (kaza tarihi)", formatDateIso(c.startDate)],
      ["Bitiş", formatDateIso(c.endDate) + (c.endDateEdited ? " (kullanıcı tarafından değiştirildi)" : "")],
      [
        "Bakıcı aylık ücreti",
        c.wageMode === "custom"
          ? `${formatMoney(c.customMonthlyWage ?? 0)} (girilen sabit tutar)`
          : [...c.processedRows, ...c.futureRows].some((r) => r.wageOverridden)
            ? "Brüt asgari ücret; (*) işaretli dönemlerde girilen farklı ücret"
            : "Brüt asgari ücret (her dönem kendi tutarıyla)",
      ],
    ]),
  ];
  if (c.processedRows.length > 0) {
    blocks.push(subheading("Hesap tarihine kadar (işlemiş dönem)"));
    blocks.push(
      dataTable(
        byMonth
          ? ["Başlangıç", "Bitiş", "Ay", "Aylık ücret", "Dönem tutarı"]
          : ["Başlangıç", "Bitiş", "Gün", "Aylık ücret", "Günlük ücret", "Dönem tutarı"],
        c.processedRows.map((r) => [
          formatDateIso(r.startDate),
          formatDateIso(r.endDate),
          byMonth ? formatCaregiverMonths(r.dayCount) : String(r.dayCount),
          formatMoney(r.monthlyWage) + (r.wageOverridden ? " (*)" : ""),
          ...(byMonth ? [] : [formatMoney(r.dailyWage)]),
          formatMoney(r.periodDamage),
        ]),
        byMonth
          ? ["", "", "", "Alt toplam", formatMoney(c.processedTotal)]
          : ["", "", "", "", "Alt toplam", formatMoney(c.processedTotal)],
        { alignRightFrom: 2, keepTogether: true }
      )
    );
  }
  if (c.futureRows.length > 0) {
    blocks.push(subheading(`Hesap tarihinden sonra (işleyecek dönem, %${result.increaseRatePercent ?? 10} artış ve iskonto)`));
    blocks.push(
      dataTable(
        ["Başlangıç", "Bitiş", byMonth ? "Ay" : "Gün", "KN", "İskonto", byMonth ? "Aylık ücret" : "Günlük ücret", "Artırılmış", "Dönem tutarı"],
        c.futureRows.map((r) => [
          formatDateIso(r.startDate),
          formatDateIso(r.endDate),
          byMonth ? formatCaregiverMonths(r.dayCount) : String(r.dayCount),
          formatKn8(r.kn),
          formatKn8(r.discountFactor),
          formatMoneyPlain(byMonth ? r.monthlyWage : r.dailyWage) + (r.wageOverridden ? " (*)" : ""),
          formatMoneyPlain(r.increasedAmount ?? 0),
          formatMoneyPlain(r.periodDamage),
        ]),
        ["", "", "", "", "", "", "Alt toplam", formatMoneyPlain(c.futureTotal)],
        { alignRightFrom: 2, keepTogether: true }
      )
    );
  }
  blocks.push(
    kvTable([
      ["Bakıcı gideri toplamı", formatMoney(c.total)],
      [`${who} kusur indirimi (${formatPercent(result.injuredFaultRate)})`, formatMoney(result.caregiverFaultDeduction)],
      ["Kusur sonrası bakıcı gideri", formatMoney(result.caregiverAfterFault)],
    ])
  );
  return blocks;
}

function otherExpenseTitle(kind: "HOSPITAL" | "TRAVEL", name: string): string {
  const base = kind === "HOSPITAL" ? "Hastane masrafı" : "Yol masrafı";
  return name ? `${base} (${name})` : base;
}

function otherExpensesSection(result: TrafficInjuryCalculationResult, who = "Davacı"): Block[] {
  const rows = result.otherExpenses ?? [];
  const covered = result.sgkCoveredExpenses ?? [];
  const coveredBlock: Block[] =
    covered.length > 0
      ? [
          bodyParagraph("SGK'nın karşıladığı aşağıdaki hastane giderleri zarar olarak hesaba katılmamıştır:"),
          dataTable(
            ["Masraf", "Tutar"],
            covered.map((c) => [otherExpenseTitle("HOSPITAL", c.name), formatMoney(c.amount)])
          ),
        ]
      : [];
  if (rows.length === 0) return covered.length > 0 ? [heading("9-B. Diğer Masraflar"), ...coveredBlock] : [];
  return [
    heading("9-B. Diğer Masraflar"),
    ...coveredBlock,
    dataTable(
      ["Masraf", "Tutar", `${who} kusuru (${formatPercent(result.injuredFaultRate)})`, "Kusur sonrası"],
      rows.map((r) => [
        otherExpenseTitle(r.kind, r.name),
        formatMoney(r.amount),
        `− ${formatMoney(r.faultDeduction)}`,
        formatMoney(r.afterFault),
      ]),
      [
        "Toplam",
        formatMoney(result.otherExpensesTotal ?? 0),
        `− ${formatMoney(result.otherExpensesFaultDeduction ?? 0)}`,
        formatMoney(result.otherExpensesAfterFault ?? 0),
      ]
    ),
  ];
}

/** AGİ eklenen satır varsa gelir bileşeni sütunları; pasif satır varsa dönem sütunu. */
function incomeCols(rows: TrafficInjuryPeriodRow[]) {
  const agi = rows.some((r) => (r.incomeDetail?.agi ?? 0) > 0);
  const coef = agi && rows.some((r) => r.incomeDetail?.coefficient != null);
  const phase = rows.some((r) => r.phase === "PASSIVE");
  return { agi, coef, phase };
}
type IncomeCols = ReturnType<typeof incomeCols>;

function incomeHead(c: IncomeCols): string[] {
  return [
    ...(c.phase ? ["Dönem"] : []),
    "Gün",
    ...(c.agi ? ["Net asgari ücret (AGİ hariç)", ...(c.coef ? ["Katsayı"] : []), "AGİ"] : []),
  ];
}

function incomeCells(r: TrafficInjuryPeriodRow, c: IncomeCols): string[] {
  const d = r.incomeDetail;
  return [
    ...(c.phase ? [r.phase === "PASSIVE" ? "Pasif" : "Aktif"] : []),
    String(r.dayCount),
    ...(c.agi
      ? [
          d ? formatMoney(d.minWage) : "—",
          ...(c.coef ? [d?.coefficient != null ? d.coefficient.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : "—"] : []),
          d && d.agi > 0 ? formatMoney(d.agi) : "—",
        ]
      : []),
  ];
}

function tempTable(result: TrafficInjuryCalculationResult): TableBlock {
  const rows = result.temporaryIncapacityPeriods;
  if (rows.length === 0) {
    return dataTable(
      ["Başlangıç", "Bitiş", "Gün", "Aylık net", "Günlük net", "Oran", "Dönem zararı"],
      [["—", "—", "—", "—", "—", "—", "Dönem yok"]]
    );
  }
  const c = incomeCols(rows);
  const head = ["Başlangıç", "Bitiş", ...incomeHead(c), "Aylık net", "Günlük net", "Oran", "Dönem zararı"];
  return dataTable(
    head,
    rows.map((r) => tempRowCells(r, c)),
    [...head.slice(0, -2).map(() => ""), "Alt toplam", formatMoney(result.temporaryIncapacityTotal)],
    { alignRightFrom: 2, keepTogether: true }
  );
}

function tempRowCells(r: TrafficInjuryPeriodRow, c: IncomeCols = incomeCols([])): string[] {
  return [
    formatDateIso(r.startDate),
    formatDateIso(r.endDate),
    ...incomeCells(r, c),
    formatMoney(r.monthlyNetIncome),
    formatMoney(r.dailyNetIncome),
    formatPercent(r.disabilityRate),
    formatMoney(r.periodDamage),
  ];
}

function processedTable(result: TrafficInjuryCalculationResult): TableBlock {
  const rows = result.processedPeriods.filter((r) => r.periodKind === "processed_permanent");
  if (rows.length === 0) {
    return dataTable(
      ["Başlangıç", "Bitiş", "Gün", "Aylık net", "Günlük net", "Maluliyet %", "Dönem zararı"],
      [["—", "—", "—", "—", "—", "—", "Dönem yok"]]
    );
  }
  const c = incomeCols(rows);
  const head = ["Başlangıç", "Bitiş", ...incomeHead(c), "Aylık net", "Günlük net", "Maluliyet %", "Dönem zararı"];
  return dataTable(
    head,
    rows.map((r) => [
      formatDateIso(r.startDate),
      formatDateIso(r.endDate),
      ...incomeCells(r, c),
      formatMoney(r.monthlyNetIncome),
      formatMoney(r.dailyNetIncome),
      formatPercent(r.disabilityRate),
      formatMoney(r.periodDamage),
    ]),
    [...head.slice(0, -2).map(() => ""), "Alt toplam", formatMoney(result.processedPermanentTotal)],
    { alignRightFrom: 2, keepTogether: true }
  );
}

function formatPhaseLabel(phase: "ACTIVE" | "PASSIVE" | undefined): string {
  if (phase === "ACTIVE") return "Aktif Dönem";
  if (phase === "PASSIVE") return "Pasif Dönem";
  return "—";
}

const futureColumns = (pct: number) => [
  "Başlangıç",
  "Bitiş",
  "Gün",
  `%${pct} artış çarpanı (KN)`,
  `%${pct} iskonto çarpanı (1/KN)`,
  "Günlük ücret",
  "İskontolu dönem geliri",
  "Maluliyet oranı",
  "Dönem zararı",
];
const FUTURE_WEIGHTS = [10, 10, 7, 13, 13, 10, 13, 9, 13];

function buildFutureTableRows(rows: TrafficInjuryPeriodRow[]): string[][] {
  const out: string[][] = [];
  let lastPhase: "ACTIVE" | "PASSIVE" | undefined;
  const hasBothPhases = rows.some((x) => x.phase === "ACTIVE") && rows.some((x) => x.phase === "PASSIVE");

  for (const r of rows) {
    if (r.phase && r.phase !== lastPhase) {
      if (hasBothPhases) out.push([formatPhaseLabel(r.phase), "", "", "", "", "", "", "", ""]);
      lastPhase = r.phase;
    }
    out.push([
      formatDateIso(r.startDate),
      formatDateIso(r.endDate),
      String(r.dayCount),
      formatKn8(r.kn),
      formatKn8(r.discountFactor),
      formatMoneyPlain(r.dailyNetIncome),
      formatMoneyPlain(r.discountedIncome),
      formatPercent(r.disabilityRate),
      formatMoneyPlain(r.periodDamage),
    ]);
  }
  return out;
}

function futureTable(result: TrafficInjuryCalculationResult): TableBlock {
  const rows = result.futurePeriods;
  const opts = { alignRightFrom: 2, weights: FUTURE_WEIGHTS, keepTogether: true };
  if (rows.length === 0) {
    return dataTable(futureColumns(result.increaseRatePercent ?? 10), [["—", "—", "—", "—", "—", "—", "—", "—", "Dönem yok"]], undefined, opts);
  }
  return dataTable(
    futureColumns(result.increaseRatePercent ?? 10),
    buildFutureTableRows(rows),
    ["", "", "", "", "", "", "", "Alt toplam", formatMoneyPlain(result.futurePermanentTotal)],
    opts
  );
}

function insuranceSection(
  draft: TrafficInjuryDraft,
  result: TrafficInjuryCalculationResult
): Block[] {
  const zmts = draft.zmtsPayments.filter((p) => p.paymentDate || p.paymentAmount > 0);
  const casco = draft.cascoPayments.filter((p) => p.paymentDate || p.paymentAmount > 0);
  const work = (draft.workInsurerPayments ?? []).filter((p) => p.paymentDate || p.paymentAmount > 0);
  const hasGarame = [...zmts, ...casco, ...work].some(isGarameEnabled);

  if (zmts.length === 0 && casco.length === 0 && work.length === 0) {
    return [bodyParagraph("Girilen sigorta ödeme kaydı bulunmamaktadır.")];
  }

  const blocks: Block[] = [
    bodyParagraph(
      hasGarame
        ? "Aşağıdaki sigorta ödeme ve limit bilgileri dosya verisinden aktarılmıştır. Garame alt bölümleri yalnızca garame hesabı seçilen kayıtlar için gösterilir."
        : "Aşağıdaki sigorta ödeme ve limit bilgileri dosya verisinden aktarılmıştır.",
      { spacingAfter: 120 }
    ),
  ];

  const garamePersonLabel = (entry: NonNullable<(typeof zmts)[0]["garameEntries"]>[0]) => {
    if (entry.subjectRef === "plaintiff") return "Davacı";
    return entry.externalPersonLabel?.trim() || "—";
  };

  const addPayments = (title: string, records: typeof zmts) => {
    if (records.length === 0) return;
    blocks.push(subheading(title));
    blocks.push(
      dataTable(
        ["Ödeme tarihi", "Ödeme tutarı", "Kişi başı limit", "Kaza başı limit", "Garame"],
        records.map((p) => [
          formatDateIso(p.paymentDate),
          formatMoney(p.paymentAmount),
          formatMoney(p.liabilityLimit),
          p.accidentLimit != null ? formatMoney(p.accidentLimit) : "—",
          isGarameEnabled(p) ? "Evet" : "Hayır",
        ])
      )
    );

    records.forEach((p, index) => {
      if (!isGarameEnabled(p)) return;
      const entries = p.garameEntries ?? [];
      blocks.push(subheading(`${title} — Garame (Kayıt ${index + 1})`));
      if (entries.length === 0) {
        blocks.push(bodyParagraph("Garame satırı girilmemiş.", { spacingAfter: 80 }));
        return;
      }
      blocks.push(
        dataTable(
          ["Kişi / tanım"],
          entries.map((e) => [garamePersonLabel(e)])
        )
      );
    });
  };

  // Tıbbi Hata sayfasında ZMTS yoktur; Kasko kartı mesleki sorumluluk sigortası olarak kullanılır.
  const malpractice = isMalpracticeType(draft.calculationType);
  if (!malpractice) addPayments("ZMTS Kayıtları", zmts);
  const guarantee = draft.calculationType === "GUARANTEE_FUND_INJURY";
  if (!guarantee) addPayments("Kasko Kayıtları", casco);
  addPayments("İş Kazası Sigortası Kayıtları", work);

  if (!malpractice) blocks.push(...legalInterestDeductionBlock("ZMTS — Yasal Faiz Hesabı", result.insuranceDeductions.zmts));
  if (!guarantee) blocks.push(...legalInterestDeductionBlock("Kasko — Yasal Faiz Hesabı", result.insuranceDeductions.casco));
  if (result.insuranceDeductions.work) {
    blocks.push(...legalInterestDeductionBlock("İş Kazası Sigortası — Yasal Faiz Hesabı", result.insuranceDeductions.work));
  }
  blocks.push(...zmtsLimitCheckBlocks(result));

  return blocks;
}

/** ZMTS kişi başı limit kontrolü: sigortadan istenebilecek tutar. */
function zmtsLimitCheckBlocks(result: TrafficInjuryCalculationResult): Block[] {
  const z = result.zmtsLimitCheck;
  if (!z) return [];
  const source =
    z.limitSource === "PAYMENT" ? "ödeme kaydına girilen" : z.limitSource === "CALCULATION" ? "hesap tarihindeki tarifeye göre" : "kaza tarihindeki tarifeye göre";
  const rows: Array<[string, string]> = [
    [`ZMTS kişi başı (sakatlanma) limiti (${source})`, formatMoney(z.limit)],
    ...(z.temporaryInLimit
      ? ([["Geçici iş göremezlik (kusur ve mahsuplar sonrası)", formatMoney(z.temporaryIncluded)]] as Array<[string, string]>)
      : []),
    ["Sürekli iş göremezlik (kusur ve PSD sonrası)", formatMoney(z.permanentIncluded)],
    ["Limitle karşılaştırılan zarar", formatMoney(z.comparedLoss)],
    ["Limit içinde kalan kısım", formatMoney(z.insurerPart)],
    ["Limiti aşan, sigortadan istenemeyen kısım", formatMoney(z.exceedingPart)],
    ...(z.paidUpdated > 0 ? ([["Yapılan ZMTS ödemeleri (yasal faizli)", `− ${formatMoney(z.paidUpdated)}`]] as Array<[string, string]>) : []),
    [z.temporaryInLimit ? "Sigortadan istenebilecek" : "Sürekli iş göremezlik için limit içinde kalan tutar", formatMoney(z.claimableFromInsurer)],
    ...(!z.temporaryInLimit
      ? ([["Geçici iş göremezlik (limitle karşılaştırılmadı)", formatMoney(z.temporaryOutsideLimit)]] as Array<[string, string]>)
      : []),
  ];
  const note = z.temporaryInLimit
    ? `Geçici ve sürekli iş göremezlik zararı toplamı, ZMTS sakatlık teminatı kişi başı limiti (${formatMoney(z.limit)}) ile sınırlanmıştır.`
    : "Yalnız sürekli iş göremezlik zararı ZMTS kişi başı limitiyle karşılaştırılmıştır; geçici iş göremezlik zararı limit karşılaştırmasına katılmamıştır.";
  return [subheading("ZMTS Kişi Başı Limit Kontrolü"), kvTable(rows), bodyParagraph(note)];
}

export function buildTrafficInjuryReportBlocks(
  draft: TrafficInjuryDraft,
  result: TrafficInjuryCalculationResult
): Block[] {
  // SGK rücuda davacı SGK'dır; kusur oranı dava dışı işçiye aittir.
  const who =
    draft.calculationType === "SGK_RECOURSE_INJURY" ? "Dava dışı işçi" : draft.calculationType === "GUARANTEE_RECOURSE_INJURY" ? "Dava dışı zarar gören" : "Davacı";
  const gr = draft.calculationType === "GUARANTEE_RECOURSE_INJURY";
  const le = result.lifeExpectancy;
  const liabilityLines =
    draft.liability.parties.length > 0
      ? draft.liability.parties.map((p) => `${p.name}: ${formatPercent(p.faultRatio)}`).join("; ")
      : "—";

  const children: Block[] = [
    {
      kind: "title",
      lines: [
        "AKTÜERYA HESAP RAPORU",
        `Hesap türü: ${injuryTypeLabel(draft.calculationType)}`,
      ],
    },

    heading("2. Dosya / Taraflar"),
    kvTable([
      ["Dosya adı", draft.common.internalFileName?.trim() || "—"],
      ["Mahkeme", draft.common.courtName?.trim() || "—"],
      ["Esas no", draft.common.caseNumber?.trim() || "—"],
      ...(draft.calculationType === "SGK_RECOURSE_INJURY"
        ? ([
            ["Davacı", "Sosyal Güvenlik Kurumu (SGK)"],
            ["Sigortalı (zarar gören)", plaintiffName(draft)],
          ] as Array<[string, string]>)
        : gr
          ? ([
              ["Davacı", recourseClaimantName(draft.guaranteeRecourse)],
              ["Dava dışı zarar gören", plaintiffName(draft)],
            ] as Array<[string, string]>)
          : ([["Davacı", plaintiffName(draft)]] as Array<[string, string]>)),
      [
        "Davalılar",
        draft.parties.defendants.length > 0
          ? draft.parties.defendants.map((d) => defendantDisplayName(d, draft.calculationType === "GUARANTEE_FUND_INJURY")).join("; ")
          : "—",
      ],
      ["Kaza tarihi", formatDateIso(draft.common.eventDate)],
      ["Hesap tarihi", formatDateIso(draft.common.calculationDate)],
      ...(result.processedYearEndDate
        ? [
            [
              "İşlemiş dönem sonu",
              `Hesap tarihindeki yılın asgari ücreti belli olduğundan işlemiş dönem ${formatDateIso(result.processedYearEndDate)} tarihine kadar hesaplanmıştır.`,
            ] as [string, string],
          ]
        : []),
    ]),

    heading(draft.calculationType === "SGK_RECOURSE_INJURY" ? "3. Sigortalı Bilgileri" : gr ? "3. Dava Dışı Zarar Gören Bilgileri" : "3. Davacı Bilgileri"),
    kvTable([
      ["Ad soyad", plaintiffName(draft)],
      ["Doğum tarihi", formatDateIso(draft.parties.plaintiff.birthDate)],
      ...(result.injuredDeathDate
        ? [
            [
              "Vefat tarihi",
              `${formatDateIso(result.injuredDeathDate)} — Zarar gören ${formatDateIso(result.injuredDeathDate)} tarihinde vefat etmiş olduğundan zarar bu tarihe kadar hesaplanmıştır.`,
            ] as [string, string],
          ]
        : []),
      ["Cinsiyet", genderLabel(draft.parties.plaintiff.gender)],
      [
        "Kaza tarihindeki tamamlanmış yaş",
        formatAgeYmd(le.ageAtAccident),
      ],
      ...(draft.parties.plaintiff.gender === "MALE" && draft.military?.status
        ? [
            [
              "Askerlik",
              draft.military.status === "COMPLETED"
                ? "Yapmış"
                : result.militaryPeriod
                  ? `Yapmamış · askerlik dönemi ${formatDateIso(result.militaryPeriod.startDate)} – ${formatDateIso(result.militaryPeriod.endDate)} (hesap yapılmaz)`
                  : "Yapmamış",
            ] as [string, string],
          ]
        : []),
    ]),

    heading("4. Kusur ve Maluliyet"),
    kvTable([
      [`${who} kusur oranı`, formatPercent(result.injuredFaultRate)],
      ["Davalı kusur oranları", liabilityLines],
      ["Dava dışı kusur oranı", formatPercent(draft.liability.externalFaultRatio ?? 0)],
      ["Maluliyet oranı", formatPercent(result.permanentDisabilityRate)],
      ["Maluliyet başlangıç tarihi", formatDateIso(draft.disability.disabilityStartDate)],
      ...(result.permanentStartAt18Date
        ? [
            [
              "Zarar hesabının başlangıcı",
              `Sürekli iş göremezlik zararı, 18 yaşını doldurduğu ${formatDateIso(result.permanentStartAt18Date)} tarihinden itibaren hesaplanmış; bu tarihten önceki dönemde hesaplanmamıştır.`,
            ] as [string, string],
          ]
        : []),
      [
        "Geçici iş göremezlik dönemleri",
        result.temporaryIncapacityBlankUnder18
          ? `${tempPeriodsSummary(draft)} — 18 yaşından küçük ve çalışmayan çocuk için rapor günlerinde zarar hesaplanmamıştır.`
          : result.temporaryIncapacitySkippedUnder18
          ? `${tempPeriodsSummary(draft)} — 18 yaşından küçük ve çalışmayan çocuk için geçici iş göremezlik hesaplanmamıştır; bu günler maluliyet oranıyla hesaplanmıştır.`
          : tempPeriodsSummary(draft),
      ],
    ]),

    heading("5. Gelir Tespiti"),
    kvTable([
      ["Gelir yöntemi", incomeMethodDescription(draft, result)],
      ["Kaza tarihindeki aylık net gelir", formatMoney(result.resolvedIncome.monthlyNetAtEvent)],
      ["Hesap tarihindeki aylık net gelir", formatMoney(result.resolvedIncome.monthlyNetAtCalculation)],
      ["Kullanılan dönemsel net ücretler", periodicWagesDescription(result)],
      ["Günlük net ücret (hesap tarihi)", formatMoney(result.dailyNetIncome)],
      ["Katsayı / açıklama", coefficientDescription(result)],
    ]),

    heading(le.manualLife ? "6. Bakiye Ömür (elle girildi)" : "6. TRH-2010"),
    kvTable([
      ...(le.manualLife
        ? ([
            [
              "Bakiye ömür kaynağı",
              `${le.manualLifeSource?.trim() || "Kullanıcı tarafından girilen değer"} esas alınarak ${formatDecimalYears(le.decimalLifeExpectancy)} kabul edilmiştir.`,
            ],
          ] as Array<[string, string]>)
        : []),
      ["Ondalıklı bakiye ömür", formatDecimalYears(le.decimalLifeExpectancy)],
      ["Yıl/ay/gün bakiye ömür", formatTrhYmd(le.lifeExpectancyYmd)],
      ["Muhtemel ömür sonu", formatDateIso(result.probableLifeEndDate)],
      ["Pasif dönem başlangıcı", formatDateIso(result.passivePhaseStartDate)],
    ]),

    heading("7. Geçici İş Göremezlik Cetveli"),
    ...(result.temporaryIncapacityGapIgnored && result.temporaryIncapacityEffectiveRange
      ? [
          bodyParagraph(
            `Geçici iş göremezlik dönemleri ${formatDateIso(result.temporaryIncapacityEffectiveRange.startDate)} – ${formatDateIso(result.temporaryIncapacityEffectiveRange.endDate)} aralığında kesintisiz kabul edilmiştir. Dönemler arasındaki boşluk kullanıcı beyanı doğrultusunda %100 geçici iş göremezlik kapsamına dahil edilmiştir.`,
            { spacingAfter: 120 }
          ),
        ]
      : []),
    tempTable(result),

    heading("8. İşlemiş Dönem Cetveli"),
    processedTable(result),

    heading("9. İşleyecek Dönem Cetveli"),
    futureTable(result),

    ...caregiverSection(result, who),
    ...otherExpensesSection(result, who),

    heading("10. Toplam ve İndirimler"),
    kvTable([
      ["Geçici İG toplamı", formatMoney(result.temporaryIncapacityTotal)],
      [
        `${who} kusur indirimi (${formatPercent(result.injuredFaultRate)})`,
        formatMoney(result.temporaryIncapacityFaultDeduction),
      ],
      ["Kusur sonrası geçici İG", formatMoney(result.temporaryIncapacityAfterFault)],
      ...((result.socialAidApplied ?? 0) > 0
        ? ([
            ["Sosyal yardım (geçici iş göremezlik) ödeneği", formatMoney(result.socialAidTotal ?? 0)],
            ...(result.socialAidRule
              ? sgkExplainLines(result.socialAidTotal ?? 0, result.socialAidFaultApplied ?? 0, result.socialAidRule, formatMoney, "Sosyal yardım ödeneği").map((l) => [l, ""] as [string, string])
              : []),
            ...((result.socialAidApplied ?? 0) < (result.socialAidDeductible ?? 0)
              ? ([["Düşülebilecek tutar geçici iş göremezlik zararıyla sınırlıdır", ""]] as Array<[string, string]>)
              : []),
            ["Sosyal yardım ödeneği mahsubu", `− ${formatMoney(result.socialAidApplied ?? 0)}`],
            ["Ödenek sonrası geçici İG", formatMoney(result.temporaryIncapacityAfterSocialAid ?? 0)],
          ] as Array<[string, string]>)
        : []),
      ["İşlemiş dönem toplamı", formatMoney(result.processedPermanentTotal)],
      ["İşleyecek dönem toplamı", formatMoney(result.futurePermanentTotal)],
      ["Maluliyet toplamı", formatMoney(result.permanentTotal)],
      [
        `${who} kusur indirimi (${formatPercent(result.injuredFaultRate)})`,
        formatMoney(result.permanentFaultDeduction),
      ],
      ["Kusur sonrası maluliyet", formatMoney(result.permanentAfterFault)],
      ...(result.caregiver
        ? ([
            ["Bakıcı gideri toplamı", formatMoney(result.caregiverTotal)],
            [`${who} kusur indirimi (${formatPercent(result.injuredFaultRate)})`, formatMoney(result.caregiverFaultDeduction)],
            ["Kusur sonrası bakıcı gideri", formatMoney(result.caregiverAfterFault)],
          ] as Array<[string, string]>)
        : []),
      ["Kusur sonrası toplam zarar", formatMoney(result.totalAfterFault)],
      ...((result.socialAidApplied ?? 0) > 0
        ? ([["Sosyal yardım ödeneği sonrası toplam", formatMoney(result.totalAfterSocialAid ?? 0)]] as Array<[string, string]>)
        : []),
      ...(result.permanentAfterPSD != null
        ? ([
            ["Maluliyet mahsupları (PSD ve sigorta ödemeleri yalnız maluliyetten düşülür)", ""],
            ["Kusur sonrası maluliyet", formatMoney(result.permanentAfterFault)],
            ...((result.psdDeductibleAfterFault ?? 0) > 0
              ? [
                  ["Peşin sermaye değeri (ilk PSD)", formatMoney(result.psdTotal)],
                  ...(result.psdRule
                    ? sgkExplainLines(result.psdTotal, result.psdFaultApplied ?? 0, result.psdRule, formatMoney).map((l) => [l, ""] as [string, string])
                    : []),
                  ...(psdOldLawNote(draft.common.eventDate, result.psdRule) ? [[psdOldLawNote(draft.common.eventDate, result.psdRule)!, ""] as [string, string]] : []),
                  ["Peşin sermaye değeri mahsubu", `− ${formatMoney(result.psdDeductibleAfterFault)}`],
                  ["PSD sonrası maluliyet", formatMoney(result.permanentAfterPSD)],
                ]
              : []),
            ...(result.insuranceDeductions.zmts.deductionTotal > 0
              ? [["ZMTS ödemesi (ana para + yasal faiz)", `− ${formatMoney(result.insuranceDeductions.zmts.deductionTotal)}`]]
              : []),
            ...(result.insuranceDeductions.casco.deductionTotal > 0
              ? [["Kasko ödemesi (ana para + yasal faiz)", `− ${formatMoney(result.insuranceDeductions.casco.deductionTotal)}`]]
              : []),
            ...((result.insuranceDeductions.work?.deductionTotal ?? 0) > 0
              ? [["İş kazası sigortası ödemesi (ana para + yasal faiz)", `− ${formatMoney(result.insuranceDeductions.work?.deductionTotal ?? 0)}`]]
              : []),
            ["Mahsup sonrası maluliyet", formatMoney(result.permanentAfterInsurance ?? 0)],
            [
              (result.socialAidApplied ?? 0) > 0 ? "Geçici iş göremezlik (ödenek sonrası)" : "Geçici iş göremezlik (kusur sonrası)",
              formatMoney(result.temporaryIncapacityAfterSocialAid ?? result.temporaryIncapacityAfterFault),
            ],
            ...(result.caregiver ? [["Bakıcı gideri (kusur sonrası)", formatMoney(result.caregiverAfterFault)]] : []),
            ...(result.otherExpenses ?? []).map((r) => [
              `${otherExpenseTitle(r.kind, r.name)} (kusur sonrası)`,
              formatMoney(r.afterFault),
            ]),
          ] as Array<[string, string]>)
        : ([
            ["Toplam PSD", formatMoney(result.psdTotal)],
            ["Kusur uygulanmış mahsup edilebilir PSD", formatMoney(result.psdDeductibleAfterFault)],
            ["PSD sonrası zarar", formatMoney(result.totalAfterPSD)],
            ...(isMalpracticeType(draft.calculationType)
              ? []
              : ([["ZMTS faizli mahsup toplamı", formatMoney(result.insuranceDeductions.zmts.deductionTotal)]] as Array<[string, string]>)),
            ...(draft.calculationType === "GUARANTEE_FUND_INJURY"
              ? []
              : ([["Kasko faizli mahsup toplamı", formatMoney(result.insuranceDeductions.casco.deductionTotal)]] as Array<[string, string]>)),
            ...((result.insuranceDeductions.work?.deductionTotal ?? 0) > 0
              ? ([["İş kazası sigortası faizli mahsup toplamı", formatMoney(result.insuranceDeductions.work?.deductionTotal ?? 0)]] as Array<[string, string]>)
              : []),
          ] as Array<[string, string]>)),
    ]),

    ...(gr
      ? []
      : [
          heading(
            isMalpracticeType(draft.calculationType)
              ? "11. Kasko / Garame"
              : draft.calculationType !== "TRAFFIC_INJURY" && draft.calculationType !== "GUARANTEE_FUND_INJURY"
              ? "11. ZMTS / Kasko / İş Kazası Sigortası / Garame"
              : draft.calculationType === "GUARANTEE_FUND_INJURY"
                ? "11. Güvence Hesabı Ödemeleri / Garame"
                : "11. ZMTS / Kasko / Garame"
          ),
          ...insuranceSection(draft, result),
        ]),
    ...(result.guaranteeRecourse
      ? guaranteeRecourseReportBlocks(result.guaranteeRecourse, { headingText: `11. ${recourseClaimantIsInsurer(draft.guaranteeRecourse) ? "Sigorta Şirketinin" : "Güvence Hesabının"} Ödedikleri ve Faiz`, death: false })
      : []),

    ...(result.sgkRecourse
      ? sgkRecourseReportBlocks(result.sgkRecourse, {
          headingText: "12. SGK'nın Ödedikleri ve Faiz",
          ceilingLabel: "Sigortalının kusur sonrası maluliyet zararı (işverenden isteyebileceği)",
          eventDate: draft.common.eventDate,
        })
      : []),
    heading(result.sgkRecourse ? "13. Sonuç" : "12. Sonuç"),
    ...sgkClaimComparisonBlocks(result.sgkRecourse),
    ...buildConclusionBlocks(draft, result),
    { kind: "paragraph", text: `Rapor oluşturulma: ${formatReportTimestamp()}`, note: true },
    { kind: "paragraph", text: RESPONSIBILITY_NOTE, note: true },
  ];

  if (result.warnings.length > 0) {
    children.splice(1, 0, bodyParagraph(`Uyarılar: ${result.warnings.join(" · ")}`));
  }

  // Tıbbi Hata sayfası: rapor aynı, yalnız kelimeler değişir (kaza → olay, davalı adları).
  const mapped = isMalpracticeType(draft.calculationType) ? mapMalpracticeStrings(children) : children;
  // Yabancı para birimiyle hesap: TL simgesi seçilen para birimine çevrilir, gelir başlığının altına not eklenir.
  const fx = reportForeign(draft);
  if (!fx) return mapped;
  const out = mapCurrencyStrings(mapped, fx.symbol);
  const notes = foreignCurrencyNotes(fx, result.zmtsLimitCheck?.limit ?? null).map(
    (text): Block => ({ kind: "paragraph", text, note: true })
  );
  const idx = out.findIndex((b) => (b as { kind?: string; text?: string }).kind === "heading" && /^5\. Gelir/.test((b as { text?: string }).text ?? ""));
  if (idx >= 0) out.splice(idx + 2, 0, ...notes);
  else out.splice(1, 0, ...notes);
  return out;
}

export async function generateTrafficInjuryWordReport(
  draft: TrafficInjuryDraft,
  result: TrafficInjuryCalculationResult
): Promise<Buffer> {
  return renderReportBlocksToDocx(buildTrafficInjuryReportBlocks(draft, result));
}

export async function generateTrafficInjuryPdfReport(
  draft: TrafficInjuryDraft,
  result: TrafficInjuryCalculationResult
): Promise<Buffer> {
  return renderReportBlocksToPdf(
    buildTrafficInjuryReportBlocks(draft, result),
    `${injuryTypeLabel(draft.calculationType)} Hesap Raporu`
  );
}

export function generateTrafficInjuryUdfReport(draft: TrafficInjuryDraft, result: TrafficInjuryCalculationResult): Buffer {
  return renderReportBlocksToUdf(buildTrafficInjuryReportBlocks(draft, result));
}

export function trafficInjuryReportFilename(draft: TrafficInjuryDraft, ext: "docx" | "pdf" | "udf" = "docx"): string {
  const base =
    draft.common.internalFileName?.trim() || (draft.calculationType === "WORK_INJURY" ? "is-kazasi-yaralanma" : draft.calculationType === "SGK_RECOURSE_INJURY" ? "sgk-rucu-yaralanma" : draft.calculationType === "GUARANTEE_FUND_INJURY" ? "guvence-hesabi-yaralanma" : draft.calculationType === "GUARANTEE_RECOURSE_INJURY" ? "guvence-rucu-yaralanma" : draft.calculationType === "MALPRACTICE_INJURY" ? "tibbi-hata-yaralanma" : "trafik-yaralanma");
  const safe = base.replace(/[^\w\u00C0-\u024F.-]+/gu, "-").replace(/-+/g, "-");
  const date = draft.common.calculationDate || new Date().toISOString().slice(0, 10);
  return `aktüerya-${safe}-${date}.${ext}`;
}
