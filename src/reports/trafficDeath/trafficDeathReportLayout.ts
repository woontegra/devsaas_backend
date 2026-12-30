import { sgkClaimComparisonBlocks, sgkRecourseReportBlocks } from "../sgkRecourseReport.js";
import { guaranteeRecourseReportBlocks } from "../guaranteeRecourseReport.js";
/**
 * TRAFFIC_DEATH rapor düzeni. Word ve PDF aynı blok sırasını, tablo bölünmelerini ve
 * sütun ağırlıklarını buradan alır; tasarım iki çıktıda ayrışmaz.
 */
import type { PeriodTables, ReportGrid, TrafficDeathReportModel } from "./trafficDeathReportModel.js";

export interface TableBlock {
  kind: "table";
  grid: ReportGrid;
  /** Bu indeksten itibaren sütunlar sağa hizalanır. */
  alignRightFrom: number;
  weights: number[];
  /** Tablo hiç bölünmeden tek sayfada gösterilir; sığmazsa yazı küçültülür. */
  keepTogether?: boolean;
  /** Çok sütunlu tablo: yazı küçük. */
  small?: boolean;
}

export type ReportBlock =
  | { kind: "title"; lines: string[] }
  | { kind: "heading"; text: string }
  | { kind: "subheading"; text: string }
  | { kind: "caption"; text: string }
  | { kind: "paragraph"; text: string; bold?: boolean; formula?: boolean; note?: boolean }
  | { kind: "kv"; rows: Array<[string, string]> }
  | TableBlock
  /** Sayfaya sığıyorsa bölünmeden aynı sayfada tutulur. */
  | { kind: "group"; blocks: ReportBlock[] }
  | { kind: "signature"; lines: string[] };

/** Bu satır sayısına kadar tablolar bölünmez; daha uzun tablolarda başlık tekrar eder. */
export const KEEP_TOGETHER_ROWS = 14;

/** Tüm raporların ve sonuç ekranlarının altındaki sorumluluk cümlesi. */
export const RESPONSIBILITY_NOTE =
  "Bu yazılım, uzman meslek mensuplarına yönelik bir hesaplama aracı olup hesaplama sonuçlarının kontrolü, değerlendirilmesi ve kullanımından doğan hukuki ve mesleki sorumluluk kullanıcıya aittir.";

const NO_RIGHT = 99;

function table(grid: ReportGrid, alignRightFrom: number, weights: number[]): TableBlock {
  return { kind: "table", grid, alignRightFrom, weights };
}

/** İşlemiş / işleyecek dönem: her hak sahibi kendi sütununda; 3'ten fazlası ayrı tabloda. */
function periodTableBlocks(pt: PeriodTables): ReportBlock[] {
  const out: ReportBlock[] = [];
  pt.tables.forEach((grid, index) => {
    if (pt.tables.length > 1) out.push({ kind: "caption", text: `Tablo ${index + 1} / ${pt.tables.length}` });
    const personCols = grid.columns.length - pt.incomeColumnCount;
    const weights = [
      0.9,
      0.9,
      ...grid.columns
        .slice(2, pt.incomeColumnCount)
        .map((c) => (c === "Gün Sayısı" ? 0.62 : c.includes("Dönem Geliri") ? 1.3 : 1)),
      ...Array.from({ length: personCols }, (_, i) => (i % 2 === 0 ? 0.55 : 1.2)),
    ];
    out.push({ ...table(grid, 2, weights), small: grid.columns.length > 9 });
  });
  return out;
}

export function buildTrafficDeathReportBlocks(model: TrafficDeathReportModel): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  const push = (...items: ReportBlock[]) => blocks.push(...items);

  push({ kind: "title", lines: model.titleLines }, { kind: "kv", rows: model.metaRows });

  push({ kind: "heading", text: "1. OLAY VE HESAPLAMA ÖZETİ" }, { kind: "paragraph", text: model.summary });

  push({ kind: "heading", text: "2. HESAPLAMAYA ESAS MÜTEVEFFA BİLGİLERİ" }, { kind: "kv", rows: model.deceasedRows });

  push(
    { kind: "heading", text: "3. GELİR VE KUSUR ESASLARI" },
    { kind: "subheading", text: "3.1 Gelir Bilgileri" },
    { kind: "kv", rows: model.incomeRows },
    { kind: "paragraph", text: model.incomeNote },
    { kind: "subheading", text: "3.2 Kusur ve Sorumluluk" },
    table({ columns: ["Taraf", "Oran"], rows: model.faultRows }, 1, [2, 1]),
    ...(model.deceasedFaultOldLawNote ? [{ kind: "paragraph", text: model.deceasedFaultOldLawNote, note: true } as ReportBlock] : [])
  );

  push(
    { kind: "heading", text: "4. HAK SAHİPLERİ VE DESTEK SÜRELERİ" },
    { kind: "subheading", text: "4.1 Hak Sahibi ve Yaşam Bilgileri" },
    table(model.claimantLives, NO_RIGHT, [1.35, 0.8, 0.75, 0.95, 1.2, 1.2, 1.2]),
    { kind: "subheading", text: "4.2 Destek Süreleri" },
    table(model.claimantSupport, NO_RIGHT, [1.6, 1, 1, 1.3]),
    ...model.bornAfterNotes.map((text) => ({ kind: "paragraph" as const, text, note: true }))
  );

  push(
    { kind: "heading", text: "5. PAYLAŞTIRMA ESASLARI" },
    { kind: "paragraph", text: model.shareIntro },
    { kind: "subheading", text: model.showSharePercentages ? "A) Pay Dağılımı" : "Pay Dağılımı" },
    table(model.shareDistribution, 1, [1.8, ...model.shareDistribution.columns.slice(1).map(() => 1)]),
    ...(model.showSharePercentages
      ? ([
          { kind: "subheading", text: "B) Yüzdesel Pay Dağılımı" },
          table(model.sharePercentages, 1, [1.8, ...model.sharePercentages.columns.slice(1).map(() => 1)]),
        ] as ReportBlock[])
      : [])
  );
  push({ kind: "paragraph", text: model.shareMethodNote, note: true });
  if (model.shareFractionNote) push({ kind: "paragraph", text: model.shareFractionNote, note: true });

  push({ kind: "heading", text: "6. İŞLEMİŞ DÖNEM HESABI" });
  if (model.processed) {
    push(...periodTableBlocks(model.processed));
    if (model.shareFractionNote && model.processedShareNote) push({ kind: "paragraph", text: model.shareFractionNote, note: true });
  } else if (model.processedEmpty) {
    push({ kind: "paragraph", text: model.processedEmpty });
  }

  push({ kind: "heading", text: "7. İŞLEYECEK DÖNEM HESABI" });
  if (model.future) {
    push(...periodTableBlocks(model.future));
    if (model.shareFractionNote && model.futureShareNote) push({ kind: "paragraph", text: model.shareFractionNote, note: true });
  } else if (model.futureEmpty) {
    push({ kind: "paragraph", text: model.futureEmpty });
  }

  push({ kind: "heading", text: "8. EVLENME İHTİMALİ İNDİRİMİ" });
  if (model.marriage.applied && model.marriage.main && model.marriage.summary) {
    push({
      kind: "group",
      blocks: [
        table(model.marriage.main, NO_RIGHT, [1.5, 1.35, 0.8, 0.75, 0.85, 0.85, 0.75]),
        { kind: "caption", text: "Evlenme İhtimali Hesap Özeti" },
        table(model.marriage.summary, NO_RIGHT, [0.8, 0.8, 1, 1.05, 1.35]),
        ...model.marriage.formulas.map((text): ReportBlock => ({ kind: "paragraph", text, formula: true })),
      ],
    });
  } else {
    push({ kind: "paragraph", text: model.marriage.message ?? "Evlenme ihtimali indirimi uygulanmamıştır." });
  }

  if (
    model.educationExpensePast ||
    model.educationExpenseFuture ||
    model.educationExpenseSummary ||
    model.educationExpenseNote
  ) {
    push({ kind: "heading", text: "EĞİTİM / YETİŞTİRME GİDERİ HESABI" });
    if (model.educationExpenseNote) {
      push({ kind: "paragraph", text: model.educationExpenseNote });
    }
    if (model.educationExpensePast) {
      push(
        { kind: "caption", text: "İşlemiş Dönem" },
        table(
          model.educationExpensePast,
          1,
          [1.6, 1.05, 1.05, 0.55, 1.05, 0.55, 1.2, 1.2].slice(
            0,
            model.educationExpensePast.columns.length
          )
        )
      );
    }
    if (model.educationExpenseFuture) {
      push(
        { kind: "caption", text: `İşleyecek Dönem (%${model.increaseRatePercent} artış / %${model.increaseRatePercent} iskonto)` },
        table(
          model.educationExpenseFuture,
          1,
          [1.4, 0.45, 0.9, 0.85, 0.85, 1.0, 1.05, 0.45, 1.1, 1.1].slice(
            0,
            model.educationExpenseFuture.columns.length
          )
        )
      );
    }
    if (model.educationExpenseSummary) {
      push(
        { kind: "caption", text: "Yetiştirme Gideri Özeti" },
        table(
          model.educationExpenseSummary,
          1,
          [1.4, 1.4, 1.4].slice(0, model.educationExpenseSummary.columns.length)
        )
      );
    }
  }

  push({ kind: "heading", text: model.insuranceHeading ?? (model.titleLines[0]?.startsWith("TIBB") ? "9. MESLEKİ SORUMLULUK SİGORTASI MAHSUP HESABI" : "9. SİGORTA VE KASKO MAHSUP HESABI") });
  if (model.insuranceEmpty) push({ kind: "paragraph", text: model.insuranceEmpty });
  for (const payment of model.insurance) {
    const paymentBlocks: ReportBlock[] = [
      { kind: "subheading", text: payment.title },
      { kind: "caption", text: "Ödeme Bilgileri" },
      table(
        {
          columns: ["Hak Sahibi", "Ödeme Türü", "Ana Ödeme", "Ödeme Tarihi", "Hesap Tarihi"],
          rows: [[payment.claimant, payment.kind, payment.principal, payment.paymentDate, payment.calculationDate]],
        },
        2,
        [1.6, 0.9, 1.1, 1, 1]
      ),
    ];
    if (payment.segments.length > 0) {
      paymentBlocks.push(
        { kind: "caption", text: "Faiz Dönemleri" },
        table(
          {
            columns: ["Başlangıç", "Bitiş", "Gün", "Oran", "Faiz Tutarı"],
            rows: payment.segments.map((segment) => [
              segment.start,
              segment.end,
              segment.days,
              segment.rate,
              segment.interest,
            ]),
          },
          2,
          [1, 1, 0.6, 0.7, 1.1]
        )
      );
    }
    paymentBlocks.push(
      { kind: "paragraph", text: payment.totalInterest },
      { kind: "paragraph", text: payment.principalLine },
      { kind: "paragraph", text: payment.updatedLine, bold: true }
    );
    push({ kind: "group", blocks: paymentBlocks });
  }

  push(
    { kind: "heading", text: "10. HAK SAHİBİ BAZLI DESTEKTEN YOKSUN KALMA ZARARI" },
    { kind: "subheading", text: "10.1 Hak Sahibi Bazlı Zarar Hesabı" },
    table(
      model.lossCalculation,
      1,
      model.lossCalculation.columns.length > 6 ? [1.15, 1, 1, 1, 1, 1.08, 1.08] : [1.15, 1, 1, 1, 1.08, 1.08]
    ),
    ...(model.claimantOwnFaultNote ? [{ kind: "paragraph", text: model.claimantOwnFaultNote, note: true } as ReportBlock] : []),
    { kind: "subheading", text: "10.2 Sigorta Mahsupları ve Kalan Zarar" },
    table(model.lossInsurance, 1, model.lossInsurance.columns.length > 5 ? [1.5, 1, 1, 1, 1, 1.1] : [1.6, 1, 1, 1, 1.1]),
    ...model.psdFormulas.map((text): ReportBlock => ({ kind: "paragraph", text, formula: true }))
  );

  model.garame.forEach((g, i) => {
    const hasRatio = g.grid.columns.length === 6;
    push({
      kind: "group",
      blocks: [
        { kind: "subheading", text: `10.${3 + i} ${g.title}` },
        { kind: "paragraph", text: g.intro },
        table(g.grid, 1, hasRatio ? [1.6, 1, 0.6, 1, 1, 1] : [1.6, 1, 1, 1, 1]),
        { kind: "paragraph", text: "Hesap nasıl yapıldı?", bold: true },
        ...g.steps.map((text) => ({ kind: "paragraph" as const, text, formula: true })),
        ...g.lines.map((text) => ({ kind: "paragraph" as const, text })),
      ],
    });
  });

  if (model.otherItems) {
    push({ kind: "heading", text: "11. DİĞER HESAP KALEMLERİ" }, { kind: "kv", rows: model.otherItems });
  }

  if (model.sgkRecourse) {
    push(
      ...sgkRecourseReportBlocks(model.sgkRecourse, {
        headingText: model.sgkRecourseHeading ?? "SGK'NIN ÖDEDİKLERİ VE FAİZ",
        ceilingLabel: "Hak sahiplerinin kusur sonrası destek zararı (isteyebilecekleri)",
        eventDate: model.eventDateIso,
      })
    );
  }
  if (model.guaranteeRecourse) {
    push(
      ...guaranteeRecourseReportBlocks(model.guaranteeRecourse, {
        headingText: model.guaranteeRecourseHeading ?? (model.guaranteeRecourse.claimantIsInsurer ? "SİGORTA ŞİRKETİNİN ÖDEDİKLERİ VE FAİZ" : "GÜVENCE HESABININ ÖDEDİKLERİ VE FAİZ"),
        death: true,
      })
    );
  }

  push(
    { kind: "heading", text: model.conclusionTitle },
    ...sgkClaimComparisonBlocks(model.sgkRecourse),
    {
      kind: "group",
      blocks: [
        ...model.conclusionLines.map((text) => ({ kind: "paragraph" as const, text })),
        { kind: "paragraph", text: RESPONSIBILITY_NOTE, note: true },
      ],
    }
  );

  return blocks;
}
