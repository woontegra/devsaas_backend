/**
 * SGK rücu raporu: kalem kalem davalıların payı ve her payın dönem dönem faizi.
 * Yaralanma ve ölüm raporlarında ortak kullanılır.
 */
import { SGK_INTEREST_LABEL, recourseExplainLines, type SgkRecourseResult } from "../calculations/sgkRecourse.js";
import type { ReportBlock, TableBlock } from "./trafficDeath/trafficDeathReportLayout.js";
import { formatDateIso, formatMoney } from "./trafficInjury/reportFormat.js";
import { psdOldLawNote } from "../calculations/psdRule.js";

const pct = (n: number) => `%${(Math.round(n * 100) / 100).toLocaleString("tr-TR")}`;

function table(columns: string[], rows: string[][], weights: number[]): TableBlock {
  return { kind: "table", grid: { columns, rows }, alignRightFrom: 1, weights, keepTogether: rows.length <= 14 };
}

/** Sonuç bölümü: SGK'nın talep ettiği tutar ile hesaplanan tutar kalem kalem yan yana (yalnız talep girildiyse). */
export function sgkClaimComparisonBlocks(result: SgkRecourseResult | undefined): ReportBlock[] {
  if (!result || !result.categories.some((c) => (c.claimedAmount ?? 0) > 0)) return [];
  return [
    table(
      ["Kalem", "SGK'nın talep ettiği", "Hesaplanan (faiz hariç)"],
      result.categories.map((c) => [c.label, c.claimedAmount != null ? formatMoney(c.claimedAmount) : "—", formatMoney(c.calculatedAmount)]),
      [2, 1.3, 1.3]
    ),
  ];
}

export function sgkRecourseReportBlocks(
  result: SgkRecourseResult,
  opts: { headingText: string; ceilingLabel: string; eventDate?: string }
): ReportBlock[] {
  const blocks: ReportBlock[] = [{ kind: "heading", text: opts.headingText }];
  blocks.push({
    kind: "paragraph",
    text: "Davacı Sosyal Güvenlik Kurumunun ödediği kalemlerden davalıların sorumlu olduğu kısımlar ve bu kısımlara işleyen faiz aşağıda kalem kalem gösterilmiştir.",
  });
  for (const cat of result.categories) {
    blocks.push({ kind: "subheading", text: cat.label });
    const oldLaw = cat.key === "psd" ? psdOldLawNote(opts.eventDate, cat.rule) : null;
    if (oldLaw) blocks.push({ kind: "paragraph", text: oldLaw, note: true });
    if (cat.excluded) {
      blocks.push({
        kind: "paragraph",
        text: "Kaza iş kazası olmadığından (normal trafik kazası) SGK tedavi giderini kural olarak geri isteyemez; bu kalem hesaba katılmamıştır.",
      });
      continue;
    }
    const interestText =
      cat.interestType === "MANUAL"
        ? `${SGK_INTEREST_LABEL.MANUAL} (yıllık ${pct(cat.manualRate ?? 0)})`
        : SGK_INTEREST_LABEL[cat.interestType];
    const startText = cat.interestFromLawsuit
      ? `dava tarihinden (${formatDateIso(cat.lawsuitDate ?? "")})`
      : cat.key === "psd"
        ? "gelirin onay tarihinden"
        : "ödeme tarihinden";
    blocks.push({
      kind: "paragraph",
      text: `Faiz: ${interestText}; ${startText} ${formatDateIso(cat.endDate)} tarihine kadar işletilmiştir.`,
    });
    for (const it of cat.items) {
      const title = `${it.notes?.trim() || cat.label}${it.date ? ` (${cat.key === "psd" ? "onay" : "ödeme"} tarihi ${formatDateIso(it.date)})` : ""}: ${formatMoney(it.amount)}`;
      blocks.push({ kind: "paragraph", text: title, bold: true });
      for (const l of recourseExplainLines(it.amount, cat.rule, formatMoney, cat.label, it.faultApplied)) {
        blocks.push({ kind: "paragraph", text: l, formula: true });
      }
      for (const l of it.liabilities) {
        if (l.segments.length === 0) {
          blocks.push({
            kind: "paragraph",
            text: `${l.name}: anapara ${formatMoney(l.principal)}; faiz işlemedi${l.interestStart ? "" : " (faiz başlangıç tarihi girilmemiş)"}.`,
          });
          continue;
        }
        blocks.push({ kind: "caption", text: `${l.name} — anapara ${formatMoney(l.principal)}` });
        blocks.push(
          table(
            ["Dönem", "Gün", "Yıllık oran", "Faiz"],
            l.segments.map((s) => [
              `${formatDateIso(s.startDate)} – ${formatDateIso(s.endDate)}`,
              String(s.days),
              pct(s.ratePercent),
              formatMoney(s.interest),
            ]),
            [2.2, 0.7, 0.9, 1.2]
          )
        );
        if (l.segments.length > 1) {
          blocks.push({
            kind: "paragraph",
            text: `${l.name} payına işleyen faiz: ${l.segments.map((s) => formatMoney(s.interest)).join(" + ")} = ${formatMoney(l.interest)}`,
            formula: true,
          });
        }
      }
    }
  }
  if (result.ceiling) {
    blocks.push({ kind: "subheading", text: "Üst sınır kontrolü" });
    blocks.push({
      kind: "kv",
      rows: [
        [opts.ceilingLabel, formatMoney(result.ceiling.amount)],
        ["SGK'nın peşin sermaye değeri olarak istediği", formatMoney(result.ceiling.psdClaim)],
      ],
    });
    blocks.push({
      kind: "paragraph",
      text: result.ceiling.exceeded
        ? "SGK'nın istediği tutar üst sınırı aşmaktadır; aşan kısım istenemez."
        : "SGK'nın istediği tutar üst sınırı aşmamaktadır; ilk peşin sermaye değeri esas alınmıştır.",
    });
  }
  return blocks;
}
