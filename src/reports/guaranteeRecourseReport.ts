/**
 * Güvence Hesabı rücu raporu: zarar görenin hesaplanan zararı ile karşılaştırma, teminat limiti / garame,
 * her ödemenin davalılardan istenebilecek kısmı ve faizi. Yaralanma ve ölüm raporlarında ortak kullanılır.
 * Yalnızca hesap adımları yazılır; kesin sonuç cümlesi kurulmaz.
 */
import {
  GUARANTEE_KIND_LABEL,
  GUARANTEE_REASON_LABEL,
  guaranteeExplainLines,
  type GuaranteeRecourseResult,
} from "../calculations/guaranteeRecourse.js";
import type { ReportBlock, TableBlock } from "./trafficDeath/trafficDeathReportLayout.js";
import { formatDateIso, formatMoney } from "./trafficInjury/reportFormat.js";

const pct = (n: number) => `%${(Math.round(n * 100) / 100).toLocaleString("tr-TR")}`;
const INTEREST_LABEL = { LEGAL: "Yasal faiz", ADVANCE: "Avans (ticari) faizi", MANUAL: "Elle girilen oran" } as const;

function table(columns: string[], rows: string[][], weights: number[]): TableBlock {
  return { kind: "table", grid: { columns, rows }, alignRightFrom: 1, weights, keepTogether: rows.length <= 14 };
}

export function guaranteeRecourseReportBlocks(r: GuaranteeRecourseResult, opts: { headingText: string; death: boolean }): ReportBlock[] {
  const blocks: ReportBlock[] = [{ kind: "heading", text: opts.headingText }];
  const gen = r.claimantIsInsurer ? "Sigorta şirketinin" : "Güvence Hesabının";
  blocks.push({
    kind: "paragraph",
    text: r.claimantIsInsurer
      ? `Davacı sigorta şirketinin (${r.claimantName}) yaptığı ödemeler, önce zarar görenin yukarıda hesaplanan zararıyla, sonra poliçenin kişi başı teminat limitiyle karşılaştırılmıştır. Hesaplanan zararı ya da limiti aşan kısım, ödeme tarihi sırasıyla son ödemelerden düşülerek rücu hesabından çıkarılmıştır. Faiz limite dahil edilmemiştir.`
      : `Davacı Güvence Hesabının yaptığı ödemeler, önce zarar görenin yukarıda hesaplanan zararıyla, sonra ${r.limitBasis === "CALCULATION" ? "hesap" : "kaza"} tarihindeki zorunlu mali sorumluluk sigortası kişi başı teminat limitiyle karşılaştırılmıştır. Hesaplanan zararı ya da limiti aşan kısım, ödeme tarihi sırasıyla son ödemelerden düşülerek rücu hesabından çıkarılmıştır. Faiz limite dahil edilmemiştir.`,
  });
  if (r.reason) {
    blocks.push({
      kind: "paragraph",
      text: `Güvence Hesabının ödeme sebebi: ${GUARANTEE_REASON_LABEL[r.reason]}${r.reason === "OTHER" && r.reasonNote?.trim() ? `: ${r.reasonNote.trim()}` : ""}`,
    });
  }

  blocks.push({ kind: "subheading", text: opts.death ? "Hesaplanan zararla karşılaştırma (hak sahibi / gider bazında)" : "Hesaplanan zararla karşılaştırma" });
  blocks.push(
    table(
      ["Zarar kalemi", "Hesaplanan zarar", `${gen} ödediği`, "Zararı aşan", "Hesaba alınan"],
      r.losses.map((l) => [l.label, formatMoney(l.loss), formatMoney(l.paidTotal), formatMoney(l.excess), formatMoney(l.countedTotal)]),
      [2.2, 1.2, 1.3, 1.1, 1.2]
    )
  );

  blocks.push({ kind: "subheading", text: r.claimantIsInsurer ? "Teminat limiti kontrolü (poliçenin kişi başı limiti)" : `Teminat limiti kontrolü (${r.limitBasis === "CALCULATION" ? "hesap" : "kaza"} tarihindeki kişi başı limit)` });
  blocks.push(
    table(
      ["Ödeme türü", "Kişi başı limit", "Limit öncesi toplam", "Limiti aşan", "Hesaba alınan"],
      r.teminat.map((t) => [
        GUARANTEE_KIND_LABEL[t.kind],
        t.limit == null ? "Bulunamadı" : `${formatMoney(t.limit)}${t.limitSource === "USER" ? " (elle)" : ""}`,
        formatMoney(t.totalBeforeLimit),
        formatMoney(t.excess),
        formatMoney(t.countedTotal),
      ]),
      [2.2, 1.2, 1.3, 1.1, 1.2]
    )
  );
  for (const t of r.teminat) {
    const g = t.garame;
    if (!g) continue;
    blocks.push({ kind: "paragraph", text: `${r.claimantIsInsurer ? "Garame" : "Garame (Güvence Hesabı Yönetmeliği m.18)"} — ${GUARANTEE_KIND_LABEL[t.kind]}`, bold: true });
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
  }

  blocks.push({ kind: "subheading", text: "Ödemeler ve faiz" });
  const interestText = r.interestType === "MANUAL" ? `${INTEREST_LABEL.MANUAL} (yıllık ${pct(r.manualRate ?? 0)})` : INTEREST_LABEL[r.interestType];
  const startText = r.interestFromLawsuit ? `takip / dava tarihinden (${formatDateIso(r.lawsuitDate ?? "")})` : "her ödemenin kendi tarihinden";
  blocks.push({ kind: "paragraph", text: `Faiz: ${interestText}; ${startText} ${formatDateIso(r.endDate)} tarihine kadar işletilmiştir.` });
  blocks.push({
    kind: "paragraph",
    text:
      r.mode === "FAULT"
        ? `İstenecek tutar: hesaba alınan tutar × davalıların kusuru (${pct(r.defendantsFault)}).`
        : "İstenecek tutar: hesaba alınan tutarın tamamı (davalılar birlikte sorumlu).",
  });
  for (const p of r.payments) {
    blocks.push({
      kind: "paragraph",
      text: `${p.notes?.trim() || "Ödeme"} — ${GUARANTEE_KIND_LABEL[p.kind]}${opts.death && p.targetLabel ? ` — ${p.targetLabel}` : ""} (ödeme tarihi ${formatDateIso(p.date ?? "")}): ${formatMoney(p.amount)}`,
      bold: true,
    });
    for (const l of guaranteeExplainLines(p, r, formatMoney)) blocks.push({ kind: "paragraph", text: l, formula: true });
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

  if (r.limitationYears) {
    blocks.push({ kind: "subheading", text: "Zamanaşımı kontrolü" });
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
  return blocks;
}

/** Sonuç maddeleri: her ödeme ayrı madde, toplam yazılmaz. */
export function guaranteeRecourseConclusionItems(r: GuaranteeRecourseResult): string[] {
  const interestText = (r.interestType === "MANUAL" ? INTEREST_LABEL.MANUAL : INTEREST_LABEL[r.interestType]).toLocaleLowerCase("tr-TR");
  return r.payments.map(
    (p) =>
      `${p.notes?.trim() || "Ödeme"} (${formatDateIso(p.date ?? "")}) için davalıların birlikte sorumlu olduğu tutar ${formatMoney(p.principal)}; bu tutara ${formatDateIso(p.interestStart ?? "")} – ${formatDateIso(r.endDate)} arasında işleyen ${interestText} ${formatMoney(p.interest)},`
  );
}
