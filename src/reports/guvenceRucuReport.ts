/**
 * Güvence Hesabı Rücu raporu (Word / PDF / UDF): taraflar, kaza ve kusur, ödemeler ve her ödemenin
 * dönem dönem faizi, zamanaşımı kontrolü ve sonuç.
 */
import {
  GR_REASON_LABEL,
  GR_KIND_LABEL,
  grExplainLines,
  type GrDraft,
  type GrResult,
} from "../calculations/guvenceRucu.js";
import { SGK_INTEREST_LABEL } from "../calculations/sgkRecourse.js";
import { RESPONSIBILITY_NOTE, type ReportBlock, type TableBlock } from "./trafficDeath/trafficDeathReportLayout.js";
import { renderReportBlocksToDocx } from "./trafficDeath/trafficDeathWordReport.js";
import { renderReportBlocksToPdf } from "./trafficDeath/trafficDeathPdfReport.js";
import { renderReportBlocksToUdf } from "./udf/udfReport.js";
import { formatDateIso, formatMoney, formatReportTimestamp } from "./trafficInjury/reportFormat.js";

const pct = (n: number) => `%${(Math.round(n * 100) / 100).toLocaleString("tr-TR")}`;

function table(columns: string[], rows: string[][], weights: number[]): TableBlock {
  return { kind: "table", grid: { columns, rows }, alignRightFrom: 1, weights, keepTogether: rows.length <= 14 };
}

export function buildGrReportBlocks(d: GrDraft, r: GrResult): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  blocks.push({ kind: "title", lines: ["AKTÜERYA HESAP RAPORU", "Hesap türü: Güvence Hesabı Rücu"] });

  blocks.push({ kind: "heading", text: "1. Dosya / Taraflar" });
  blocks.push({
    kind: "kv",
    rows: [
      ["Dosya adı", d.fileName?.trim() || "—"],
      ["Mahkeme", d.courtName?.trim() || "—"],
      ["Esas no", d.caseNumber?.trim() || "—"],
      ["Davacı", "Güvence Hesabı"],
      ["Davalılar", r.defendants.map((x) => x.name).join("; ") || "—"],
      ["Zarar gören", d.injuredName?.trim() || "—"],
      ["Kaza tarihi", formatDateIso(d.eventDate ?? "")],
      ["Hesap tarihi", formatDateIso(d.calculationDate ?? "")],
    ],
  });

  blocks.push({ kind: "heading", text: "2. Kaza ve Kusur" });
  blocks.push({
    kind: "kv",
    rows: [
      ["Güvence Hesabının ödeme sebebi", d.reason ? `${GR_REASON_LABEL[d.reason]}${d.reason === "OTHER" && d.reasonNote?.trim() ? `: ${d.reasonNote.trim()}` : ""}` : "—"],
      ["Sürücünün kusuru", pct(d.driverFault ?? 0)],
      ["Zarar görenin kusuru", pct(d.injuredFault ?? 0)],
      ["Dava dışı kusur", pct(d.externalFault ?? 0)],
      ["İstenecek tutar", r.mode === "FAULT" ? "Ödenen tutar × sürücünün kusuru (davalılar birlikte sorumlu)" : "Ödenen tutarın tamamı (davalılar birlikte sorumlu)"],
    ],
  });

  blocks.push({ kind: "heading", text: "3. Teminat Limiti Kontrolü" });
  blocks.push({
    kind: "paragraph",
    text: `Güvence Hesabının ödemeleri kaza tarihindeki (${formatDateIso(d.eventDate ?? "")}) zorunlu mali sorumluluk sigortası kişi başı teminat limitleriyle sınırlıdır. Sakatlanma / ölüm ile sağlık / tedavi gideri limitleri birbirinden bağımsızdır; faiz limite dahil edilmemiştir.${r.teminat.some((t) => t.garame) ? " Aynı kazada birden fazla zarar gören bulunduğundan garame (Güvence Hesabı Yönetmeliği m.18) ayrıca değerlendirilmiştir." : ""} Limiti aşan kısım, ödeme tarihi sırasıyla son ödemelerden düşülerek rücu hesabından çıkarılmıştır.`,
  });
  blocks.push(
    table(
      ["Ödeme türü", "Kişi başı limit", "Ödenen toplam", "Hesaptan çıkarılan", "Hesaba alınan"],
      r.teminat.map((t) => [
        GR_KIND_LABEL[t.kind],
        t.limit == null ? "Bulunamadı" : `${formatMoney(t.limit)}${t.limitSource === "USER" ? " (elle)" : ""}`,
        formatMoney(t.paidTotal),
        formatMoney(t.excess),
        formatMoney(t.countedTotal),
      ]),
      [1.9, 1.2, 1.2, 1.2, 1.2]
    )
  );
  for (const t of r.teminat) {
    const g = t.garame;
    if (!g) continue;
    blocks.push({ kind: "paragraph", text: `Garame — ${GR_KIND_LABEL[t.kind]}`, bold: true });
    blocks.push({
      kind: "paragraph",
      text: `Kaza başı limit: ${formatMoney(g.accidentLimit)}${g.accidentLimitSource === "TABLE" ? " (otomobil grubu: kişi başı limit × 5)" : " (elle)"}; bu zarar görenin tazminatı: ${formatMoney(g.own)}; aynı kazadaki toplam tazminat: ${formatMoney(g.total)}`,
      formula: true,
    });
    blocks.push(
      g.share != null
        ? { kind: "paragraph", text: `Garame payı: ${formatMoney(g.accidentLimit)} × ${formatMoney(g.own)} ÷ ${formatMoney(g.total)} = ${formatMoney(g.share)}`, formula: true }
        : { kind: "paragraph", text: `Toplam tazminat (${formatMoney(g.total)}) kaza başı limiti (${formatMoney(g.accidentLimit)}) aşmadığından garame indirimi yapılmamıştır.`, formula: true }
    );
    if (t.cap != null) blocks.push({ kind: "paragraph", text: `Hesaba alınabilecek en yüksek tutar: ${formatMoney(t.cap)}`, formula: true });
  }

  blocks.push({ kind: "heading", text: "4. Güvence Hesabının Ödedikleri ve Faiz" });
  const interestText =
    r.interestType === "MANUAL" ? `${SGK_INTEREST_LABEL.MANUAL} (yıllık ${pct(r.manualRate ?? 0)})` : SGK_INTEREST_LABEL[r.interestType];
  const startText = r.interestFromLawsuit ? `takip / dava tarihinden (${formatDateIso(r.lawsuitDate ?? "")})` : "her ödemenin kendi tarihinden";
  blocks.push({ kind: "paragraph", text: `Faiz: ${interestText}; ${startText} ${formatDateIso(r.endDate)} tarihine kadar işletilmiştir.` });
  for (const p of r.payments) {
    blocks.push({ kind: "paragraph", text: `${p.notes?.trim() || "Ödeme"} — ${GR_KIND_LABEL[p.kind]} (ödeme tarihi ${formatDateIso(p.date ?? "")}): ${formatMoney(p.amount)}`, bold: true });
    for (const l of grExplainLines(p, r, formatMoney)) blocks.push({ kind: "paragraph", text: l, formula: true });
    if (p.segments.length === 0) {
      blocks.push({ kind: "paragraph", text: "Faiz işlemedi." });
      continue;
    }
    blocks.push({ kind: "caption", text: `Davalılar (birlikte) — anapara ${formatMoney(p.principal)}` });
    blocks.push(
      table(
        ["Dönem", "Gün", "Yıllık oran", "Faiz"],
        p.segments.map((s) => [`${formatDateIso(s.startDate)} – ${formatDateIso(s.endDate)}`, String(s.days), pct(s.ratePercent), formatMoney(s.interest)]),
        [2.2, 0.7, 0.9, 1.2]
      )
    );
    if (p.segments.length > 1) {
      blocks.push({ kind: "paragraph", text: `İşleyen faiz: ${p.segments.map((s) => formatMoney(s.interest)).join(" + ")} = ${formatMoney(p.interest)}`, formula: true });
    }
  }

  let n = 5;
  if (r.limitationYears) {
    blocks.push({ kind: "heading", text: `${n++}. Zamanaşımı Kontrolü` });
    blocks.push({
      kind: "paragraph",
      text: `Girilen süre ${r.limitationYears} yıl; başlangıç ${r.limitationFrom === "EVENT" ? "kaza tarihi" : "ödeme tarihi"}; takip / dava tarihi ${formatDateIso(r.suitDate ?? "")}.`,
    });
    blocks.push(
      table(
        ["Ödeme", "Süre başlangıcı", "Sürenin dolduğu gün", "Durum"],
        r.payments
          .filter((p) => p.limitation)
          .map((p) => [
            `${p.notes?.trim() || "Ödeme"} (${formatDateIso(p.date ?? "")})`,
            formatDateIso(p.limitation!.start),
            formatDateIso(p.limitation!.deadline),
            p.limitation!.expired ? "Süre geçmiş görünüyor" : "Süre içinde",
          ]),
        [2, 1.1, 1.2, 1.3]
      )
    );
  }

  blocks.push({ kind: "heading", text: `${n}. Sonuç` });
  const items = r.payments.map(
    (p, i) =>
      `${i + 1}) ${p.notes?.trim() || "Ödeme"} (${formatDateIso(p.date ?? "")}) için davalıların birlikte sorumlu olduğu tutar ${formatMoney(p.principal)}; bu tutara ${formatDateIso(p.interestStart ?? "")} – ${formatDateIso(r.endDate)} arasında işleyen ${interestText.toLocaleLowerCase("tr-TR")} ${formatMoney(p.interest)},`
  );
  blocks.push({
    kind: "group",
    blocks: [
      ...items.map((text): ReportBlock => ({ kind: "paragraph", text })),
      { kind: "paragraph", text: `Rapor oluşturulma: ${formatReportTimestamp()}`, note: true },
      { kind: "paragraph", text: RESPONSIBILITY_NOTE, note: true },
    ],
  });
  if (r.warnings.length > 0) blocks.splice(1, 0, { kind: "paragraph", text: `Uyarılar: ${r.warnings.join(" · ")}` });
  return blocks;
}

export async function generateGrReport(d: GrDraft, r: GrResult, format: "docx" | "pdf" | "udf"): Promise<Buffer> {
  const blocks = buildGrReportBlocks(d, r);
  if (format === "pdf") return renderReportBlocksToPdf(blocks, "Güvence Hesabı Rücu Hesap Raporu");
  if (format === "udf") return renderReportBlocksToUdf(blocks);
  return renderReportBlocksToDocx(blocks);
}
