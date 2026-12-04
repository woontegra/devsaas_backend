/**
 * Denkleştirici adalet raporu (Word / PDF).
 * Bilirkişi raporu düzeninde: her ödeme için 1. yöntem (göstergeler ayrı) ve
 * 2. yöntem (TÜFE ve Yİ-ÜFE tek kalem) bölümleri, özet tabloları ve sonuç.
 * Tasarım, ölüm raporunun Word/PDF çizicilerini kullanır.
 */
import type { ReportBlock } from "../trafficDeath/trafficDeathReportLayout.js";
import { renderReportBlocksToDocx } from "../trafficDeath/trafficDeathWordReport.js";
import { renderReportBlocksToPdf } from "../trafficDeath/trafficDeathPdfReport.js";
import { renderReportBlocksToUdf } from "../udf/udfReport.js";
import type {
  DenklestiriciResult,
  IndicatorResult,
  Method2Item,
  PaymentResult,
} from "../../calculations/denklestirici/calculateDenklestirici.js";

export interface DenklestiriciReportMeta {
  fileNo?: string;
  parties?: string;
}

const TR_MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

const m2 = (n: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const num = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(n);

function trDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return d ? `${d}.${m}.${y}` : `${m}.${y}`;
}

function monthPhrase(ym: string | null): string {
  if (!ym) return "";
  const y = ym.slice(0, 4);
  const m = Number(ym.slice(5, 7));
  return `${y} Yılı ${TR_MONTHS[m - 1]} Ayındaki`;
}

/** 1. yöntem kalemleri: her gösterge ayrı (tam hassasiyet; gösterimde 2 hane). */
function method1Items(p: PaymentResult): Method2Item[] {
  const out: Method2Item[] = [];
  for (const ind of p.indicators) {
    if (ind.status !== "OK" || ind.ratio === null || !ind.paymentValue) continue;
    const pct = Math.round((ind.ratio - 1) * 10000) / 100;
    const key = ind.key as Method2Item["key"] | "CPI" | "PPI";
    out.push({
      key: key as Method2Item["key"],
      label: ind.label,
      paymentValue: ind.paymentValue,
      paymentValueDate: ind.paymentValueDate,
      caseValue: ind.caseValue,
      caseValueDate: ind.caseValueDate,
      quantity: Math.round((p.amountTl / ind.paymentValue) * 100) / 100,
      ...(ind.key === "CPI" ? { cpiChangePercent: pct } : {}),
      ...(ind.key === "PPI" ? { ppiChangePercent: pct } : {}),
      valueTl: Math.round(p.amountTl * ind.ratio * 100) / 100,
    });
  }
  return out;
}

function lines(texts: string[]): ReportBlock[] {
  return texts.map((text) => ({ kind: "paragraph", text }) as ReportBlock);
}

function rowTable(columns: string[], row: string[]): ReportBlock {
  return { kind: "table", grid: { columns, rows: [row] }, alignRightFrom: 99, weights: columns.map(() => 1) };
}

function itemBlocks(it: Method2Item, p: PaymentResult, caseDate: string): ReportBlock[] {
  const odeme = trDate(p.date);
  const dava = trDate(caseDate);
  const ilk = `${m2(p.amountTl)} TL`;
  const son = `${m2(it.valueTl)} TL`;
  const key = it.key as string;
  const byKey = (k: string): IndicatorResult | undefined => p.indicators.find((x) => x.key === k);

  if (key === "CPI" || key === "PPI") {
    const nm = key === "CPI" ? "TÜFE" : "Yİ-ÜFE";
    const pct = (key === "CPI" ? it.cpiChangePercent : it.ppiChangePercent) ?? 0;
    return [
      { kind: "subheading", text: `${nm} Üzerinden yapılan hesaplamalara göre,` },
      rowTable(["Olay Tarihi", "Değerlendirme Tarihi", "İlk Tutar", "Son Tutar"], [odeme, dava, ilk, son]),
      {
        kind: "paragraph",
        text: `${odeme} tarihindeki ${ilk}’nin ${nm} Değişim Oranı: %${m2(pct)} artış oranı ile Dava tarihi olan ${dava} tarihindeki parasal değeri ${son}’dir.`,
      },
      ...lines([
        `${monthPhrase(it.paymentValueDate)} ${nm}: ${num(it.paymentValue)}`,
        `${monthPhrase(it.caseValueDate)} ${nm}: ${num(it.caseValue)}`,
        `${nm} Değişim Oranı: %${m2(pct)} artış`,
      ]),
    ];
  }
  if (key === "CPI_PPI") {
    const cpi = byKey("CPI");
    const ppi = byKey("PPI");
    return [
      { kind: "subheading", text: "TÜFE ve Yİ-ÜFE Ortalaması Üzerinden yapılan hesaplamalara göre," },
      rowTable(["Olay Tarihi", "Değerlendirme Tarihi", "İlk Tutar", "Son Tutar"], [odeme, dava, ilk, son]),
      {
        kind: "paragraph",
        text: `${odeme} tarihindeki ${ilk}’nin TÜFE ve Yİ-ÜFE Ortalama Değişim Oranı: %${m2(it.averageChangePercent ?? 0)} artış oranı ile Dava tarihi olan ${dava} tarihindeki parasal değeri ${son}’dir.`,
      },
      ...lines([
          `${monthPhrase(it.paymentValueDate)} TÜFE: ${num(cpi?.paymentValue)}`,
          `${monthPhrase(it.caseValueDate)} TÜFE: ${num(cpi?.caseValue)}`,
          `TÜFE Değişim Oranı: %${m2(it.cpiChangePercent ?? 0)} artış`,
          `${monthPhrase(it.paymentValueDate)} Yİ-ÜFE: ${num(ppi?.paymentValue)}`,
          `${monthPhrase(it.caseValueDate)} Yİ-ÜFE: ${num(ppi?.caseValue)}`,
          `Yİ-ÜFE Değişim Oranı: %${m2(it.ppiChangePercent ?? 0)} artış`,
          `TÜFE ve Yİ-ÜFE Ortalama Değişim Oranı: %${m2(it.averageChangePercent ?? 0)} artış oranı.`,
      ]),
    ];
  }
  const pv = it.paymentValue ?? 0;
  const cv = it.caseValue ?? 0;
  const q = it.quantity ?? 0;
  if (key === "GOLD") {
    return [
      { kind: "subheading", text: "ALTIN Üzerinden yapılan hesaplamalara göre," },
      rowTable(
        ["Olay Tarihi", "İlk Tutar", `Gram Altın Karşılığı (${m2(pv)} TL)`, `Değerlendirme Tarihi ${dava} Gram Altın Fiyatı`, "Son Tutar"],
        [odeme, ilk, `${m2(q)} Gram`, `${m2(cv)} TL`, son]
      ),
      {
        kind: "paragraph",
        text: `${odeme} tarihindeki ${ilk}’nin ${m2(q)} Gram karşılığı Dava tarihi olan ${dava} tarihindeki parasal değeri ${son}’dir. (${m2(p.amountTl)} / ${m2(pv)} = ${m2(q)} Gram, ${m2(q)} X ${m2(cv)} = ${m2(it.valueTl)})`,
      },
    ];
  }
  if (key === "USD" || key === "EUR") {
    const name = key === "USD" ? "DOLAR" : "EURO";
    const word = key === "USD" ? "Dolar" : "Euro";
    return [
      { kind: "subheading", text: `${name} Üzerinden yapılan hesaplama,` },
      rowTable(
        ["Olay Tarihi", "İlk Tutar", `${word} Karşılığı (Kur ${num(pv)} TL)`, `Değerlendirme Tarihi ${dava}`, "Son Tutar"],
        [odeme, ilk, `${m2(q)} ${key}`, `1 ${word} Kur: ${num(cv)} TL`, son]
      ),
      {
        kind: "paragraph",
        text: `${odeme} tarihindeki ${ilk}’nin Dava tarihi olan ${dava} tarihindeki parasal değeri ${son}’dir. (${m2(p.amountTl)} / ${num(pv)} = ${m2(q)} ${key}, ${m2(q)} X ${num(cv)} = ${m2(it.valueTl)} TL)`,
      },
    ];
  }
  const isWorker = key === "MIN_WAGE";
  const what = isWorker ? "İşçi Maaşı" : "Memur Maaşı";
  return [
    {
      kind: "subheading",
      text: isWorker
        ? "İşçi Maaşları (Net Asgari Ücret) Üzerinden yapılan hesaplamalara göre,"
        : "Memur Maaşları (En Düşük) Üzerinden yapılan hesaplamalara göre,",
    },
    rowTable(
      ["Olay Tarihi", "İlk Tutar", `Olay Tarihi ${what}`, `Değerlendirme Tarihi ${dava} ${what}`, "Son Tutar"],
      [odeme, ilk, `${m2(pv)} TL`, `${m2(cv)} TL`, son]
    ),
    {
      kind: "paragraph",
      text: `${odeme} tarihindeki ${ilk}’nin Dava tarihi olan ${dava} tarihindeki parasal değeri ${son}’dir. (${m2(p.amountTl)} / ${m2(pv)} X ${m2(cv)} = ${m2(it.valueTl)} TL)`,
    },
  ];
}

function summaryLabel(key: string): string {
  switch (key) {
    case "CPI_PPI":
      return "TÜFE ve Yİ-ÜFE Ortalaması üzerinden";
    case "CPI":
      return "TÜFE üzerinden";
    case "PPI":
      return "Yİ-ÜFE üzerinden";
    case "GOLD":
      return "ALTIN üzerinden";
    case "USD":
      return "DOLAR üzerinden";
    case "EUR":
      return "EURO üzerinden";
    case "MIN_WAGE":
      return "İşçi Maaşları üzerinden";
    default:
      return "Memur Maaşları üzerinden";
  }
}

function methodBlocks(title: string, p: PaymentResult, items: Method2Item[], average: number, caseDate: string): ReportBlock[] {
  const out: ReportBlock[] = [{ kind: "heading", text: title }];
  for (const it of items) out.push({ kind: "group", blocks: itemBlocks(it, p, caseDate) });
  for (const x of p.indicators.filter((i) => i.status === "EXCLUDED")) {
    out.push({ kind: "paragraph", text: `${x.label}: ${x.note ?? "hesaba girmez"}` });
  }
  const dava = trDate(caseDate);
  const total = Math.round(items.reduce((s, x) => s + x.valueTl, 0) * 100) / 100;
  out.push({
    kind: "group",
    blocks: [
      { kind: "subheading", text: "Denkleştirici Adalet İlkesi uyarınca ortalama parasal değer" },
      {
        kind: "table",
        grid: {
          columns: ["Kalem", "Tutar"],
          rows: [
            [`${trDate(p.date)} tarihine göre güncellenecek tutar`, `${m2(p.amountTl)} TL`],
            ...items.map((it) => [`${summaryLabel(it.key)} Dava Tarihi ${dava} tarihindeki değeri`, `${m2(it.valueTl)} TL`]),
          ],
          footer: [
            ["Toplam", `${m2(total)} TL`],
            [`Denkleştirici Adalet İlkesi Uyarınca Ortalama değeri (Toplam Tutar / ${items.length})`, `${m2(average)} TL`],
          ],
        },
        alignRightFrom: 1,
        weights: [3, 1],
      },
    ],
  });
  return out;
}

export function buildDenklestiriciReportBlocks(result: DenklestiriciResult, meta: DenklestiriciReportMeta): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  const today = new Date().toISOString().slice(0, 10);
  blocks.push({ kind: "title", lines: ["DENKLEŞTİRİCİ ADALET İLKESİ", "HESAP RAPORU"] });
  const kv: Array<[string, string]> = [];
  if (meta.fileNo) kv.push(["Dosya No", meta.fileNo]);
  if (meta.parties) kv.push(["Taraflar", meta.parties]);
  kv.push(["Dava Tarihi", trDate(result.caseDate)]);
  kv.push(["Döviz Göstergesi", result.currency === "USD" ? "ABD Doları (TCMB)" : "Euro (TCMB)"]);
  kv.push([
    "Memur Maaşı Serisi",
    result.civilServantSeries === "A" ? "En düşük memur maaşı, aile yardımı dahil" : "15/1 hizmetli net maaşı, bekâr, aile yardımı hariç",
  ]);
  kv.push(["Rapor Tarihi", trDate(today)]);
  blocks.push({ kind: "kv", rows: kv });

  blocks.push({
    kind: "paragraph",
    text:
      "Geçmişte ödenmiş paranın dava tarihindeki gerçek alım gücü karşılığı; döviz kuru, gram altın, TÜFE, Yİ-ÜFE, net asgari ücret ve en düşük memur maaşındaki değişimlerin ortalaması alınarak Denkleştirici Adalet İlkesi uyarınca hesaplanmıştır. Veriler T.C. Merkez Bankası (EVDS), TÜİK ve Çalışma ve Sosyal Güvenlik Bakanlığı kaynaklıdır. 1. yöntemde göstergeler ayrı ayrı, 2. yöntemde TÜFE ve Yİ-ÜFE ortalaması tek kalem olarak değerlendirilmiştir.",
  });
  for (const n of result.notes) blocks.push({ kind: "paragraph", text: n });

  result.payments.forEach((p, i) => {
    const prefix = result.payments.length > 1 ? `${i + 1}. ÖDEME (${trDate(p.date)} — ${m2(p.amountTl)} TL) — ` : "";
    if (!p.ok) {
      blocks.push({ kind: "heading", text: `${prefix}HESAPLANAMADI` });
      for (const n of p.notes) blocks.push({ kind: "paragraph", text: n });
      return;
    }
    if (p.isOldLira) blocks.push({ kind: "paragraph", text: `Ödeme eski lira ile girilmiştir: ${p.enteredAmount.toLocaleString("tr-TR")} eski TL = ${m2(p.amountTl)} TL.` });
    blocks.push(...methodBlocks(`${prefix}1. YÖNTEM (GÖSTERGELER AYRI AYRI)`, p, method1Items(p), p.updatedValue ?? 0, result.caseDate));
    if (p.method2) {
      blocks.push(
        ...methodBlocks(`${prefix}2. YÖNTEM (TÜFE VE Yİ-ÜFE ORTALAMASI TEK KALEM)`, p, p.method2.items, p.method2.averageValue, result.caseDate)
      );
    }
  });

  blocks.push({ kind: "heading", text: "SONUÇ" });
  const odemeler = result.payments.map((p) => `${trDate(p.date)} tarihindeki ${m2(p.amountTl)} TL`).join(", ");
  blocks.push({
    kind: "paragraph",
    text: `Davaya konu ${odemeler} ödemenin Denkleştirici Adalet İlkesi uyarınca Dava tarihi olan ${trDate(result.caseDate)} tarihindeki parasal değeri;`,
  });
  blocks.push({
    kind: "kv",
    rows: [
      ["1. Yöntem (göstergeler ayrı ayrı)", result.totalUpdatedValue !== null ? `${m2(result.totalUpdatedValue)} TL` : "Hesaplanamadı"],
      [
        "2. Yöntem (TÜFE ve Yİ-ÜFE ortalaması tek kalem)",
        result.totalUpdatedValueMethod2 != null ? `${m2(result.totalUpdatedValueMethod2)} TL` : "Hesaplanamadı",
      ],
    ],
  });
  blocks.push({ kind: "paragraph", text: "olarak hesaplanmıştır." });
  blocks.push({
    kind: "paragraph",
    text:
      "Uyarı: Bu hesaplama, kullanıcı tarafından girilen bilgiler ile T.C. Merkez Bankası, TÜİK ve Çalışma ve Sosyal Güvenlik Bakanlığı verileri esas alınarak program tarafından yapılmıştır. Girilen bilgilerin doğruluğunun kontrolü ve hesaplamanın kullanılmasından doğan her türlü hukuki sorumluluk kullanıcıya aittir.",
  });
  return blocks;
}

export async function generateDenklestiriciReport(
  result: DenklestiriciResult,
  meta: DenklestiriciReportMeta,
  format: "docx" | "pdf" | "udf"
): Promise<Buffer> {
  const blocks = buildDenklestiriciReportBlocks(result, meta);
  if (format === "udf") return renderReportBlocksToUdf(blocks);
  return format === "pdf"
    ? // PDF'te Cambria'nın ölçüleri aynı, açık lisanslı ikizi Caladea gömülür
      renderReportBlocksToPdf(blocks, "Denkleştirici Adalet İlkesi Hesap Raporu", {
        regularFont: "Caladea-Regular.ttf",
        boldFont: "Caladea-Bold.ttf",
        justify: true,
      })
    : renderReportBlocksToDocx(blocks, { font: "Cambria", justify: true });
}
