/**
 * Güvence Hesabı Rücu (yaralanma ve ölüm sayfalarının son adımı).
 *
 * Önce dava dışı zarar görenin (ölümde hak sahiplerinin) zararı yaralanma / ölüm sayfasındaki gibi
 * hesaplanır. Sonra Güvence Hesabının yaptığı ödemelerden davalılardan istenebilecek kısım bulunur:
 *
 *   1) Gerçek zarar sınırı: her ödeme, ait olduğu zarar kalemiyle karşılaştırılır
 *      (yaralanma: sakatlanma ödemesi ↔ kalıcı + geçici iş göremezlik zararı,
 *       sağlık ödemesi ↔ bakıcı gideri + tedavi ve diğer masraflar;
 *       ölüm: hak sahibine yapılan ödeme ↔ o hak sahibinin zararı,
 *       cenaze / ölüm öncesi gider ödemesi ↔ kusur sonrası giderler).
 *      Zararı aşan kısım istenemez.
 *   2) Teminat limiti: Güvence Hesabının ödemeleri kaza tarihindeki ZMSS kişi başı limitleriyle
 *      sınırlıdır; "sakatlanma ve ölüm" ile "sağlık / tedavi gideri" limitleri ayrıdır. Aynı kazada
 *      birden fazla zarar gören varsa garame payı (Yönetmelik m.18) da sınırdır. Faiz limite girmez.
 *   Her iki sınırda da aşan kısım ödeme tarihi sırasıyla son ödemelerden düşülür.
 *   3) İstenecek tutar: hesaba alınan tutarın tamamı ya da davalıların kusuru oranında.
 *   4) Faiz: her ödemenin kendi tarihinden ya da takip / dava tarihinden; zamanaşımı yalnızca uyarıdır.
 */
import { ADVANCE_INTEREST_RATE_PERIODS } from "../data/advanceInterestRates.js";
import { LEGAL_INTEREST_RATE_PERIODS } from "../data/legalInterestRates.js";
import { zmtsPersonLimitAt } from "../data/zmtsLimits.js";
import { accrueInterest, type SgkInterestSegment } from "./sgkRecourse.js";

export type GuaranteeKind = "BODILY" | "HEALTH";

export const GUARANTEE_KIND_LABEL: Record<GuaranteeKind, string> = {
  BODILY: "Sakatlanma / ölüm",
  HEALTH: "Sağlık / tedavi gideri (bakıcı dahil)",
};

export interface GuaranteeGarameInput {
  /** Kaza başı limit; boşsa otomobil grubu limiti (kişi başı × 5) */
  accidentLimit?: number;
  ownCompensation?: number;
  totalCompensation?: number;
}


/** Rücu davasında davacı: Güvence Hesabı (varsayılan) ya da ödeme yapan sigorta şirketi. */
export type RecourseClaimant = "GUARANTEE_FUND" | "INSURER";

export function recourseClaimantIsInsurer(b: { claimant?: RecourseClaimant } | undefined): boolean {
  return b?.claimant === "INSURER";
}
/** Davacının adı: "Güvence Hesabı" ya da girilen sigorta şirketi adı. */
export function recourseClaimantName(b: { claimant?: RecourseClaimant; insurerName?: string } | undefined): string {
  return recourseClaimantIsInsurer(b) ? b?.insurerName?.trim() || "Sigorta şirketi" : "Güvence Hesabı";
}
/** Cümle içinde iyelik hâli: "Güvence Hesabının" / "Sigorta şirketinin" (şirket adına ek getirmemek için). */
export function recourseClaimantGen(b: { claimant?: RecourseClaimant } | undefined): string {
  return recourseClaimantIsInsurer(b) ? "Sigorta şirketinin" : "Güvence Hesabının";
}

/** Taslakta saklanan Güvence rücu bilgileri */
export interface GuaranteeRecourseBlock {
  /** Davacı: Güvence Hesabı (varsayılan) ya da sigorta şirketi */
  claimant?: RecourseClaimant;
  insurerName?: string;
  reason?: "UNINSURED" | "STOLEN" | "UNKNOWN" | "OTHER";
  reasonNote?: string;
  payments?: Array<{
    id: string;
    notes?: string;
    date?: string;
    amount?: number;
    kind?: GuaranteeKind;
    /** Ölüm: ödemenin yapıldığı hak sahibi ya da "EXPENSES" (cenaze / ölüm öncesi giderler) */
    target?: string;
  }>;
  teminat?: { bodilyLimit?: number; healthLimit?: number };
  /** Kişi başı limit hangi tarihe göre: kaza tarihi (varsayılan) ya da hesap tarihi */
  limitBasis?: "ACCIDENT" | "CALCULATION";
  garame?: { enabled?: boolean; bodily?: GuaranteeGarameInput; health?: GuaranteeGarameInput };
  /** Tamamı (varsayılan) ya da davalıların kusuru oranında */
  mode?: "FULL" | "FAULT";
  interest?: {
    start?: "OWN_DATE" | "LAWSUIT_DATE";
    lawsuitDate?: string;
    type?: "LEGAL" | "ADVANCE" | "MANUAL";
    manualRate?: number;
    endDate?: string;
  };
  limitation?: { years?: number; from?: "PAYMENT" | "EVENT"; suitDate?: string };
}

export interface GuaranteeTarget {
  key: string;
  label: string;
  /** Kusur ve indirimler sonrası gerçek zarar */
  loss: number;
}

export interface GuaranteeContext {
  death: boolean;
  eventDate: string;
  calculationDate: string;
  /** Kusur listesindeki davalılar (ad ve kusur oranı) */
  defendants: Array<{ name: string; faultRate: number }>;
  /** Yaralanma: BODILY / HEALTH; ölüm: hak sahipleri + EXPENSES */
  targets: GuaranteeTarget[];
}

export interface GuaranteeGarameRow {
  accidentLimit: number;
  accidentLimitSource: "TABLE" | "USER";
  own: number;
  total: number;
  share: number | null;
}

export interface GuaranteePaymentResult {
  notes?: string;
  date?: string;
  kind: GuaranteeKind;
  target: string;
  targetLabel: string;
  amount: number;
  /** Gerçek zararı aşan, hesaptan çıkarılan kısım */
  lossExcess: number;
  /** Teminat limitini (ya da garame payını) aşan, hesaptan çıkarılan kısım */
  limitExcess: number;
  countedAmount: number;
  principal: number;
  interestStart?: string;
  interest: number;
  segments: SgkInterestSegment[];
  limitation?: { start: string; deadline: string; expired: boolean };
}

export interface GuaranteeRecourseResult {
  mode: "FULL" | "FAULT";
  defendantsFault: number;
  defendants: Array<{ name: string; faultRate: number }>;
  reason?: GuaranteeRecourseBlock["reason"];
  reasonNote?: string;
  /** Davacının adı ve sigorta şirketi mi */
  claimantName: string;
  claimantIsInsurer: boolean;
  interestType: "LEGAL" | "ADVANCE" | "MANUAL";
  manualRate?: number;
  interestFromLawsuit: boolean;
  lawsuitDate?: string;
  endDate: string;
  /** Zarar kalemi bazında: ödenen, gerçek zarar, aşan */
  losses: Array<{ target: string; label: string; loss: number; paidTotal: number; excess: number; countedTotal: number }>;
  /** Kişi başı limitin alındığı tarih türü ve tarihi */
  limitBasis: "ACCIDENT" | "CALCULATION";
  limitBasisDate: string;
  /** Limit türü bazında: kişi başı limit, garame, aşan */
  teminat: Array<{
    kind: GuaranteeKind;
    limit: number | null;
    limitSource: "TABLE" | "USER" | "NONE";
    garame?: GuaranteeGarameRow;
    cap: number | null;
    totalBeforeLimit: number;
    excess: number;
    countedTotal: number;
  }>;
  payments: GuaranteePaymentResult[];
  paidTotal: number;
  countedTotal: number;
  principalTotal: number;
  interestTotal: number;
  limitationYears?: number;
  limitationFrom?: "PAYMENT" | "EVENT";
  suitDate?: string;
}

export const GUARANTEE_REASON_LABEL: Record<NonNullable<GuaranteeRecourseBlock["reason"]>, string> = {
  UNINSURED: "Aracın trafik sigortası yoktu",
  STOLEN: "Araç çalıntı / gasp edilmişti",
  UNKNOWN: "Araç / sürücü tespit edilemedi",
  OTHER: "Diğer",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isIso = (v: unknown): v is string => typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const money = (n: number) => Math.round(n * 100) / 100;
const tl = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const trDate = (iso?: string) => (iso && ISO.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
/** Otomobil / insan taşıma grubunda kaza başı limit, kişi başı limitin 5 katıdır (SEDDK tarifeleri). */
const OTOMOBIL_ACCIDENT_FACTOR = 5;

function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + years, m - 1, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Yaralanmada ödeme türü zarar kalemini belirler; ölümde kullanıcının seçtiği hak sahibi / giderler. */
export function guaranteeTargetOf(death: boolean, p: { kind?: GuaranteeKind; target?: string }): string {
  if (!death) return (p.kind ?? "BODILY") === "HEALTH" ? "HEALTH" : "BODILY";
  return p.target?.trim() || "";
}

type Push = (field: string, message: string) => void;

/** Güvence rücu bloğunu denetler (alan adları guaranteeRecourse.* ile başlar). */
export function validateGuaranteeRecourseBlock(block: GuaranteeRecourseBlock | undefined, death: boolean, targetKeys: Set<string>, push: Push): void {
  const b = block ?? {};
  const pays = Array.isArray(b.payments) ? b.payments : [];
  if (!pays.some((p) => (p.amount ?? 0) > 0)) push("guaranteeRecourse.payments", `${recourseClaimantGen(b)} yaptığı en az bir ödeme girilmelidir.`);
  if (recourseClaimantIsInsurer(b) && !b.insurerName?.trim()) push("guaranteeRecourse.insurerName", "Sigorta şirketinin adını girin.");
  pays.forEach((p, i) => {
    if (typeof p.amount === "number" && p.amount < 0) push(`guaranteeRecourse.payments[${i}].amount`, `${i + 1}. ödemenin tutarı negatif olamaz.`);
    if ((p.amount ?? 0) > 0 && !isIso(p.date)) push(`guaranteeRecourse.payments[${i}].date`, `${i + 1}. ödemenin tarihi girilmelidir.`);
    if (p.kind != null && p.kind !== "BODILY" && p.kind !== "HEALTH") push(`guaranteeRecourse.payments[${i}].kind`, `${i + 1}. ödemenin türü seçilmelidir.`);
    if (death && (p.amount ?? 0) > 0 && !targetKeys.has(guaranteeTargetOf(true, p))) {
      push(`guaranteeRecourse.payments[${i}].target`, `${i + 1}. ödemenin kime yapıldığı seçilmelidir.`);
    }
  });
  for (const [k, v] of [["guaranteeRecourse.teminat.bodilyLimit", b.teminat?.bodilyLimit], ["guaranteeRecourse.teminat.healthLimit", b.teminat?.healthLimit]] as const) {
    if (v != null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) push(k, "Teminat limiti doğru girilmelidir.");
  }
  if (b.garame?.enabled) {
    const kinds = new Set(pays.filter((p) => (p.amount ?? 0) > 0).map((p) => p.kind ?? "BODILY"));
    for (const [k, key, g] of [["BODILY", "bodily", b.garame.bodily], ["HEALTH", "health", b.garame.health]] as const) {
      if (!kinds.has(k)) continue;
      const own = g?.ownCompensation ?? 0;
      const total = g?.totalCompensation ?? 0;
      const label = GUARANTEE_KIND_LABEL[k].toLocaleLowerCase("tr-TR");
      if (!(own > 0)) push(`guaranteeRecourse.garame.${key}.ownCompensation`, `Garame için bu zarar görenin tazminatı girilmelidir (${label}).`);
      if (!(total > 0)) push(`guaranteeRecourse.garame.${key}.totalCompensation`, `Garame için toplam tazminat girilmelidir (${label}).`);
      if (own > 0 && total > 0 && own > total + 0.001) push(`guaranteeRecourse.garame.${key}.totalCompensation`, "Toplam tazminat, bu zarar görenin tazminatından küçük olamaz.");
    }
  }
  if (b.interest?.start === "LAWSUIT_DATE" && !isIso(b.interest.lawsuitDate)) push("guaranteeRecourse.interest.lawsuitDate", "Faiz için takip / dava tarihi girilmelidir.");
  if (b.interest?.type === "MANUAL") {
    const r = b.interest.manualRate;
    if (typeof r !== "number" || !Number.isFinite(r) || r <= 0 || r > 1000) push("guaranteeRecourse.interest.manualRate", "Faiz için sıfırdan büyük bir oran girin.");
  }
  if (b.interest?.endDate && !isIso(b.interest.endDate)) push("guaranteeRecourse.interest.endDate", "Faiz bitiş tarihi doğru girilmelidir.");
  const lim = b.limitation;
  if (lim?.years != null && (typeof lim.years !== "number" || !Number.isFinite(lim.years) || lim.years <= 0 || lim.years > 50)) {
    push("guaranteeRecourse.limitation.years", "Zamanaşımı süresi 1 ile 50 yıl arasında olmalıdır.");
  }
  if ((lim?.years ?? 0) > 0 && !isIso(lim?.suitDate)) push("guaranteeRecourse.limitation.suitDate", "Zamanaşımı kontrolü için takip / dava tarihi girilmelidir.");
  if (b.mode === "FAULT") {
    // Davalıların kusuru kusur adımında girilir; burada ayrıca denetlenmez.
  }
}

/** Ödemeleri tarih sırasıyla bir üst sınıra kadar doldurur; aşan kısımları ödeme sırasına göre döner. */
function fillUpTo(items: Array<{ i: number; date: string; amount: number }>, cap: number): Map<number, number> {
  const cut = new Map<number, number>();
  let remaining = cap;
  for (const it of [...items].sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i)) {
    const counted = money(Math.max(0, Math.min(it.amount, remaining)));
    remaining = money(remaining - counted);
    const c = money(it.amount - counted);
    if (c > 0) cut.set(it.i, c);
  }
  return cut;
}

export function calculateGuaranteeRecourse(
  block: GuaranteeRecourseBlock | undefined,
  ctx: GuaranteeContext,
  warnings: string[]
): GuaranteeRecourseResult {
  const b = block ?? {};
  const mode = b.mode ?? "FULL";
  const defendantsFault = money(ctx.defendants.reduce((s, d) => s + (d.faultRate || 0), 0));
  const interestType = b.interest?.type ?? "LEGAL";
  const fromLawsuit = b.interest?.start === "LAWSUIT_DATE";
  const endDate = b.interest?.endDate || ctx.calculationDate || "";
  const rates =
    interestType === "MANUAL" ? Math.max(0, b.interest?.manualRate ?? 0) : interestType === "ADVANCE" ? ADVANCE_INTEREST_RATE_PERIODS : LEGAL_INTEREST_RATE_PERIODS;

  const valid = (b.payments ?? []).filter((p) => (p.amount ?? 0) > 0);
  const amounts = valid.map((p) => money(p.amount ?? 0));
  const targetOf = valid.map((p) => guaranteeTargetOf(ctx.death, p));
  const kindOf = valid.map((p) => (p.kind ?? "BODILY") as GuaranteeKind);
  const items = (filter: (i: number) => boolean, amountOf: (i: number) => number) =>
    valid.map((p, i) => ({ i, date: p.date ?? "", amount: amountOf(i) })).filter((x) => filter(x.i) && x.amount > 0);

  // 1) Gerçek zarar sınırı (zarar kalemi bazında)
  const lossExcess = new Map<number, number>();
  const losses: GuaranteeRecourseResult["losses"] = [];
  for (const t of ctx.targets) {
    const idx = items((i) => targetOf[i] === t.key, (i) => amounts[i]!);
    if (idx.length === 0) continue;
    const paidTotal = money(idx.reduce((s, x) => s + x.amount, 0));
    const loss = money(Math.max(0, t.loss));
    const cut = fillUpTo(idx, loss);
    let excess = 0;
    for (const [i, c] of cut) {
      lossExcess.set(i, c);
      excess = money(excess + c);
    }
    if (excess > 0) {
      warnings.push(`${t.label}: ${recourseClaimantGen(b)} ödemeleri (${tl(paidTotal)}) hesaplanan zararı (${tl(loss)}) aşıyor; aşan ${tl(excess)} rücu hesabından çıkarıldı.`);
    }
    losses.push({ target: t.key, label: t.label, loss, paidTotal, excess, countedTotal: money(paidTotal - excess) });
  }
  const afterLoss = (i: number) => money(amounts[i]! - (lossExcess.get(i) ?? 0));

  // 2) Teminat limiti ve garame (limit türü bazında)
  const limitBasis: "ACCIDENT" | "CALCULATION" = b.limitBasis === "CALCULATION" ? "CALCULATION" : "ACCIDENT";
  const limitBasisDate = limitBasis === "CALCULATION" ? ctx.calculationDate : ctx.eventDate;
  const basisWord = limitBasis === "CALCULATION" ? "hesap tarihindeki" : "kaza tarihindeki";
  const tableLimit = limitBasisDate ? zmtsPersonLimitAt(limitBasisDate) : null;
  const limitExcess = new Map<number, number>();
  const teminat: GuaranteeRecourseResult["teminat"] = [];
  for (const k of ["BODILY", "HEALTH"] as GuaranteeKind[]) {
    const idx = items((i) => kindOf[i] === k, afterLoss);
    if (!valid.some((_, i) => kindOf[i] === k)) continue;
    const u = k === "BODILY" ? b.teminat?.bodilyLimit : b.teminat?.healthLimit;
    const limit = typeof u === "number" && u > 0 ? money(u) : tableLimit;
    const limitSource: "TABLE" | "USER" | "NONE" = typeof u === "number" && u > 0 ? (u === tableLimit ? "TABLE" : "USER") : tableLimit != null ? "TABLE" : "NONE";
    let garame: GuaranteeGarameRow | undefined;
    const g = b.garame?.enabled ? (k === "BODILY" ? b.garame.bodily : b.garame.health) : undefined;
    if (g && (g.ownCompensation ?? 0) > 0 && (g.totalCompensation ?? 0) > 0) {
      const tableAcc = tableLimit != null ? money(tableLimit * OTOMOBIL_ACCIDENT_FACTOR) : null;
      const accidentLimit = typeof g.accidentLimit === "number" && g.accidentLimit > 0 ? money(g.accidentLimit) : tableAcc;
      if (accidentLimit != null) {
        const own = money(g.ownCompensation!);
        const total = money(g.totalCompensation!);
        const share = total > accidentLimit ? money((accidentLimit * own) / total) : null;
        garame = { accidentLimit, accidentLimitSource: accidentLimit === tableAcc ? "TABLE" : "USER", own, total, share };
      } else {
        warnings.push(`Garame için kaza başı limit bulunamadı (${GUARANTEE_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}); garame uygulanmadı.`);
      }
    }
    const gCap = garame?.share ?? null;
    const cap = limit == null ? gCap : gCap == null ? limit : Math.min(limit, gCap);
    const totalBeforeLimit = money(idx.reduce((s, x) => s + x.amount, 0));
    let excess = 0;
    if (cap != null) {
      for (const [i, c] of fillUpTo(idx, cap)) {
        limitExcess.set(i, c);
        excess = money(excess + c);
      }
      if (excess > 0) {
        const which = gCap != null && gCap === cap ? `garame payını (${tl(cap)})` : `${basisWord} kişi başı teminat limitini (${tl(cap)})`;
        warnings.push(`${GUARANTEE_KIND_LABEL[k]} ödemelerinin hesaba alınan toplamı (${tl(totalBeforeLimit)}) ${which} aşıyor; aşan ${tl(excess)} rücu hesabından çıkarıldı.`);
      }
    }
    if (limit == null) {
      warnings.push(`${basisWord.charAt(0).toLocaleUpperCase("tr-TR")}${basisWord.slice(1)} kişi başı teminat limiti bulunamadı (${GUARANTEE_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}); kişi başı limit kontrolü yapılmadı.`);
    }
    teminat.push({ kind: k, limit, limitSource, ...(garame ? { garame } : {}), cap, totalBeforeLimit, excess, countedTotal: money(totalBeforeLimit - excess) });
  }

  // 3–4) İstenecek tutar, faiz, zamanaşımı
  const years = b.limitation?.years && b.limitation.years > 0 ? b.limitation.years : undefined;
  const limFrom = b.limitation?.from ?? "PAYMENT";
  const suitDate = b.limitation?.suitDate;
  const labelOf = new Map(ctx.targets.map((t) => [t.key, t.label]));
  const payments: GuaranteePaymentResult[] = valid.map((p, i) => {
    const amount = amounts[i]!;
    const le = lossExcess.get(i) ?? 0;
    const lim = limitExcess.get(i) ?? 0;
    const countedAmount = money(amount - le - lim);
    const principal = mode === "FAULT" ? money(countedAmount * (defendantsFault / 100)) : countedAmount;
    const start = fromLawsuit ? b.interest?.lawsuitDate : p.date;
    const acc = start && endDate && principal > 0 ? accrueInterest(principal, start, endDate, rates, warnings) : { interest: 0, segments: [] };
    let limitation: GuaranteePaymentResult["limitation"];
    if (years && suitDate) {
      const limStart = limFrom === "EVENT" ? ctx.eventDate : p.date;
      if (limStart) {
        const deadline = addYears(limStart, years);
        limitation = { start: limStart, deadline, expired: suitDate > deadline };
        if (limitation.expired) {
          warnings.push(`${p.notes?.trim() || "Ödeme"} (${trDate(p.date)}) için ${years} yıllık süre ${trDate(deadline)} tarihinde dolmuş görünüyor; takip / dava tarihi ${trDate(suitDate)}.`);
        }
      }
    }
    return {
      notes: p.notes,
      date: p.date,
      kind: kindOf[i]!,
      target: targetOf[i]!,
      targetLabel: labelOf.get(targetOf[i]!) ?? "",
      amount,
      lossExcess: le,
      limitExcess: lim,
      countedAmount,
      principal,
      interestStart: start,
      interest: acc.interest,
      segments: acc.segments,
      ...(limitation ? { limitation } : {}),
    };
  });

  return {
    mode,
    defendantsFault,
    defendants: ctx.defendants,
    reason: recourseClaimantIsInsurer(b) ? undefined : b.reason,
    reasonNote: recourseClaimantIsInsurer(b) ? undefined : b.reasonNote,
    claimantName: recourseClaimantName(b),
    claimantIsInsurer: recourseClaimantIsInsurer(b),
    interestType,
    manualRate: interestType === "MANUAL" ? b.interest?.manualRate : undefined,
    interestFromLawsuit: fromLawsuit,
    lawsuitDate: fromLawsuit ? b.interest?.lawsuitDate : undefined,
    endDate,
    losses,
    limitBasis,
    limitBasisDate,
    teminat,
    payments,
    paidTotal: money(payments.reduce((s, p) => s + p.amount, 0)),
    countedTotal: money(payments.reduce((s, p) => s + p.countedAmount, 0)),
    principalTotal: money(payments.reduce((s, p) => s + p.principal, 0)),
    interestTotal: money(payments.reduce((s, p) => s + p.interest, 0)),
    limitationYears: years,
    limitationFrom: years ? limFrom : undefined,
    suitDate: years ? suitDate : undefined,
  };
}

/** Ekranda ve raporda yazılan ara adımlar (bir ödeme için). */
export function guaranteeExplainLines(p: GuaranteePaymentResult, r: GuaranteeRecourseResult, fmt: (n: number) => string): string[] {
  const lines: string[] = [];
  let running = p.amount;
  if (p.lossExcess > 0) {
    lines.push(`Hesaplanan zararı aşan kısım çıkarıldı: ${fmt(running)} − ${fmt(p.lossExcess)} = ${fmt(money(running - p.lossExcess))}`);
    running = money(running - p.lossExcess);
  }
  if (p.limitExcess > 0) {
    lines.push(`Teminat limitini aşan kısım çıkarıldı: ${fmt(running)} − ${fmt(p.limitExcess)} = ${fmt(money(running - p.limitExcess))}`);
  }
  if (r.mode === "FAULT") {
    lines.push(`Davalıların kusuru oranında: ${fmt(p.countedAmount)} × %${r.defendantsFault.toLocaleString("tr-TR")} = ${fmt(p.principal)}`);
  } else {
    lines.push(`Hesaba alınan tutarın tamamı: ${fmt(p.countedAmount)}`);
  }
  return lines;
}
