/**
 * Güvence Hesabı Rücu: Güvence Hesabının zarar görene yaptığı ödemeler için sorumlulardan
 * (araç işleteni, sürücü, aracı çalan / gasp eden) istenebilecek tutar ve her ödemenin faizi.
 *
 * İstenecek tutar:
 *   Tamamı (varsayılan): ödenen tutarın tamamı; davalılar birlikte (müteselsil) sorumlu.
 *   Kusur oranında:      ödenen tutar × sürücünün kusuru; davalılar birlikte sorumlu.
 * Faiz: her ödemenin kendi tarihinden (ya da takip / dava tarihinden) bitiş tarihine kadar;
 *   yasal faiz ve avans faizi dönem dönem, elle oran sabit (anapara × oran × gün / 36500).
 * Zamanaşımı: süre kullanıcı tarafından girilir; program karar vermez, yalnızca uyarır.
 * Teminat limiti: Güvence Hesabının ödemeleri kaza tarihindeki ZMSS kişi başı limitleriyle sınırlıdır
 *   (Sigortacılık K. m.14, Güvence Hesabı Yönetmeliği). "Sakatlanma ve ölüm" ile "sağlık / tedavi
 *   gideri (bakıcı dahil)" limitleri birbirinden bağımsızdır; faiz limite girmez. Limiti aşan kısım
 *   ödeme tarihi sırasıyla en son ödemelerden düşülür ve rücu hesabına alınmaz.
 */
import { ADVANCE_INTEREST_RATE_PERIODS } from "../data/advanceInterestRates.js";
import { LEGAL_INTEREST_RATE_PERIODS } from "../data/legalInterestRates.js";
import { zmtsPersonLimitAt } from "../data/zmtsLimits.js";
import { accrueInterest, type SgkInterestSegment } from "./sgkRecourse.js";

export type GrDefendantRole = "OPERATOR" | "DRIVER" | "THIEF";
export type GrReason = "UNINSURED" | "STOLEN" | "OTHER";
export type GrPaymentKind = "BODILY" | "HEALTH";

export interface GrGarameInput {
  /** Kaza başı limit; boşsa otomobil grubu limiti (kişi başı × 5) */
  accidentLimit?: number;
  /** Bu zarar görenin tazminatı */
  ownCompensation?: number;
  /** Aynı kazadaki bütün zarar görenlerin toplam tazminatı (bu kişi dahil) */
  totalCompensation?: number;
}

export interface GrGarameRow {
  accidentLimit: number;
  accidentLimitSource: "TABLE" | "USER";
  own: number;
  total: number;
  exceeded: boolean;
  /** Garame payı; toplam kaza başı limiti aşmıyorsa null */
  share: number | null;
}

/** Otomobil / insan taşıma grubunda kaza başı limit, kişi başı limitin 5 katıdır (SEDDK tarifeleri). */
const OTOMOBIL_ACCIDENT_FACTOR = 5;

export const GR_KIND_LABEL: Record<GrPaymentKind, string> = {
  BODILY: "Sakatlanma / ölüm",
  HEALTH: "Sağlık / tedavi gideri (bakıcı dahil)",
};

export const GR_ROLE_LABEL: Record<GrDefendantRole, string> = {
  OPERATOR: "Araç işleteni (sahibi)",
  DRIVER: "Sürücü",
  THIEF: "Aracı çalan / gasp eden",
};

export const GR_REASON_LABEL: Record<GrReason, string> = {
  UNINSURED: "Aracın trafik sigortası yoktu",
  STOLEN: "Araç çalıntı / gasp edilmişti",
  OTHER: "Diğer",
};

export interface GrDraft {
  fileName?: string;
  courtName?: string;
  caseNumber?: string;
  eventDate?: string;
  calculationDate?: string;
  injuredName?: string;
  defendants?: Array<{ id: string; role: GrDefendantRole; name?: string }>;
  reason?: GrReason;
  reasonNote?: string;
  driverFault?: number;
  injuredFault?: number;
  externalFault?: number;
  payments?: Array<{ id: string; notes?: string; date?: string; amount?: number; kind?: GrPaymentKind }>;
  /** Kişi başı teminat limitleri; boşsa kaza tarihindeki ZMSS limiti kullanılır. */
  teminat?: { bodilyLimit?: number; healthLimit?: number };
  /** Aynı kazada birden fazla zarar gören varsa garame (Yönetmelik m.18), tür bazında. */
  garame?: { enabled?: boolean; bodily?: GrGarameInput; health?: GrGarameInput };
  /** Tamamı (varsayılan) ya da sürücünün kusuru oranında */
  mode?: "FULL" | "FAULT";
  interest?: {
    start?: "OWN_DATE" | "LAWSUIT_DATE";
    lawsuitDate?: string;
    type?: "LEGAL" | "ADVANCE" | "MANUAL";
    manualRate?: number;
    endDate?: string;
  };
  limitation?: {
    /** Süre (yıl); boşsa kontrol yapılmaz */
    years?: number;
    /** Sürenin başlangıcı: ödeme tarihi (varsayılan) ya da kaza tarihi */
    from?: "PAYMENT" | "EVENT";
    /** Takip / dava tarihi */
    suitDate?: string;
  };
}

export interface GrPaymentResult {
  notes?: string;
  date?: string;
  kind: GrPaymentKind;
  /** Güvence Hesabının ödediği tutar */
  amount: number;
  /** Teminat limitini aşan, hesaptan çıkarılan kısım */
  limitExcess: number;
  /** Limit içinde kalan (hesaba alınan) tutar */
  countedAmount: number;
  /** Davalıların birlikte sorumlu olduğu anapara */
  principal: number;
  interestStart?: string;
  interest: number;
  segments: SgkInterestSegment[];
  limitation?: { start: string; deadline: string; expired: boolean };
}

export interface GrResult {
  mode: "FULL" | "FAULT";
  driverFault: number;
  defendants: Array<{ role: GrDefendantRole; name: string }>;
  interestType: "LEGAL" | "ADVANCE" | "MANUAL";
  manualRate?: number;
  interestFromLawsuit: boolean;
  lawsuitDate?: string;
  endDate: string;
  payments: GrPaymentResult[];
  limitationYears?: number;
  limitationFrom?: "PAYMENT" | "EVENT";
  suitDate?: string;
  /** Kaza tarihindeki kişi başı teminat limitleri ve tür bazında karşılaştırma */
  teminat: Array<{ kind: GrPaymentKind; limit: number | null; limitSource: "TABLE" | "USER" | "NONE"; garame?: GrGarameRow; cap: number | null; paidTotal: number; countedTotal: number; excess: number }>;
  warnings: string[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isIso = (v: unknown): v is string => typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const money = (n: number) => Math.round(n * 100) / 100;
const pctOk = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y + years, m - 1, 1));
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

const GR_ROLE_SHORT: Record<GrDefendantRole, string> = {
  OPERATOR: "araç işleteni",
  DRIVER: "sürücü",
  THIEF: "aracı çalan / gasp eden",
};

const trDate = (iso?: string) => (iso && ISO.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

export function defendantName(d: { role: GrDefendantRole; name?: string }): string {
  const n = d.name?.trim();
  return n ? `${n} (${GR_ROLE_SHORT[d.role]})` : GR_ROLE_LABEL[d.role];
}

/** Girişleri denetler; hatalar alan adlarıyla döner. */
export function validateGrDraft(raw: unknown): { draft: GrDraft | null; errors: Array<{ field: string; message: string }> } {
  const errors: Array<{ field: string; message: string }> = [];
  const push = (field: string, message: string) => errors.push({ field, message });
  if (!raw || typeof raw !== "object") return { draft: null, errors: [{ field: "", message: "Dosya bilgileri eksik gönderildi." }] };
  const d = raw as GrDraft;
  if (!isIso(d.eventDate)) push("eventDate", "Kaza tarihi girilmelidir.");
  if (!isIso(d.calculationDate)) push("calculationDate", "Hesap tarihi girilmelidir.");
  const defs = Array.isArray(d.defendants) ? d.defendants : [];
  if (defs.length === 0) push("defendants", "En az bir davalı seçilmelidir.");
  for (const [k, v] of [
    ["driverFault", d.driverFault],
    ["injuredFault", d.injuredFault],
    ["externalFault", d.externalFault],
  ] as const) {
    if (v != null && !pctOk(v)) push(k, "Kusur oranı 0 ile 100 arasında olmalıdır.");
  }
  const total = (d.driverFault ?? 0) + (d.injuredFault ?? 0) + (d.externalFault ?? 0);
  if (total > 100.0001) push("driverFault", "Kusur oranlarının toplamı %100'ü geçemez.");
  if (d.mode === "FAULT" && !((d.driverFault ?? 0) > 0)) push("driverFault", "Kusur oranında istenecekse sürücünün kusur oranı girilmelidir.");
  const pays = Array.isArray(d.payments) ? d.payments : [];
  if (!pays.some((p) => (p.amount ?? 0) > 0)) push("payments", "Güvence Hesabının yaptığı en az bir ödeme girilmelidir.");
  const fromLawsuit = d.interest?.start === "LAWSUIT_DATE";
  pays.forEach((p, i) => {
    if (typeof p.amount === "number" && p.amount < 0) push(`payments[${i}].amount`, `${i + 1}. ödemenin tutarı negatif olamaz.`);
    if ((p.amount ?? 0) > 0 && !isIso(p.date)) push(`payments[${i}].date`, `${i + 1}. ödemenin tarihi girilmelidir.`);
    if (p.kind != null && p.kind !== "BODILY" && p.kind !== "HEALTH") push(`payments[${i}].kind`, `${i + 1}. ödemenin türü seçilmelidir.`);
  });
  for (const [k, v] of [["teminat.bodilyLimit", d.teminat?.bodilyLimit], ["teminat.healthLimit", d.teminat?.healthLimit]] as const) {
    if (v != null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) push(k, "Teminat limiti doğru girilmelidir.");
  }
  if (d.garame?.enabled) {
    const kindsUsed = new Set(pays.filter((p) => (p.amount ?? 0) > 0).map((p) => p.kind ?? "BODILY"));
    for (const [k, key, g] of [["BODILY", "bodily", d.garame.bodily], ["HEALTH", "health", d.garame.health]] as const) {
      if (!kindsUsed.has(k)) continue;
      const own = g?.ownCompensation ?? 0;
      const total = g?.totalCompensation ?? 0;
      if (!(own > 0)) push(`garame.${key}.ownCompensation`, `Garame için bu zarar görenin tazminatı girilmelidir (${GR_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}).`);
      if (!(total > 0)) push(`garame.${key}.totalCompensation`, `Garame için toplam tazminat girilmelidir (${GR_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}).`);
      if (own > 0 && total > 0 && own > total + 0.001) push(`garame.${key}.totalCompensation`, "Toplam tazminat, bu zarar görenin tazminatından küçük olamaz.");
    }
  }
  if (fromLawsuit && !isIso(d.interest?.lawsuitDate)) push("interest.lawsuitDate", "Faiz için takip / dava tarihi girilmelidir.");
  if (d.interest?.type === "MANUAL") {
    const r = d.interest.manualRate;
    if (typeof r !== "number" || !Number.isFinite(r) || r <= 0 || r > 1000) push("interest.manualRate", "Faiz için sıfırdan büyük bir oran girin.");
  }
  if (d.interest?.endDate && !isIso(d.interest.endDate)) push("interest.endDate", "Faiz bitiş tarihi doğru girilmelidir.");
  const lim = d.limitation;
  if (lim?.years != null && (typeof lim.years !== "number" || !Number.isFinite(lim.years) || lim.years <= 0 || lim.years > 50)) {
    push("limitation.years", "Zamanaşımı süresi 1 ile 50 yıl arasında olmalıdır.");
  }
  if ((lim?.years ?? 0) > 0 && !isIso(lim?.suitDate)) push("limitation.suitDate", "Zamanaşımı kontrolü için takip / dava tarihi girilmelidir.");
  return { draft: errors.length === 0 ? d : null, errors };
}

export function calculateGr(d: GrDraft): GrResult {
  const warnings: string[] = [];
  const mode = d.mode ?? "FULL";
  const driverFault = d.driverFault ?? 0;
  const interestType = d.interest?.type ?? "LEGAL";
  const fromLawsuit = d.interest?.start === "LAWSUIT_DATE";
  const endDate = d.interest?.endDate || d.calculationDate || "";
  const rates =
    interestType === "MANUAL"
      ? Math.max(0, d.interest?.manualRate ?? 0)
      : interestType === "ADVANCE"
        ? ADVANCE_INTEREST_RATE_PERIODS
        : LEGAL_INTEREST_RATE_PERIODS;
  const years = d.limitation?.years && d.limitation.years > 0 ? d.limitation.years : undefined;
  const limFrom = d.limitation?.from ?? "PAYMENT";
  const suitDate = d.limitation?.suitDate;

  // Teminat limiti: tür bazında, ödeme tarihi sırasıyla doldurulur; aşan kısım son ödemelerden düşülür.
  const tableLimit = d.eventDate ? zmtsPersonLimitAt(d.eventDate) : null;
  const userLimit = { BODILY: d.teminat?.bodilyLimit, HEALTH: d.teminat?.healthLimit };
  const kinds: GrPaymentKind[] = ["BODILY", "HEALTH"];
  const limitOf = (k: GrPaymentKind): { limit: number | null; source: "TABLE" | "USER" | "NONE" } => {
    const u = userLimit[k];
    if (typeof u === "number" && u > 0) return { limit: money(u), source: u === tableLimit ? "TABLE" : "USER" };
    return tableLimit != null ? { limit: tableLimit, source: "TABLE" } : { limit: null, source: "NONE" };
  };
  const valid = (d.payments ?? []).filter((p) => (p.amount ?? 0) > 0);
  const excessByIndex = new Map<number, number>();
  const teminat: GrResult["teminat"] = [];
  const tl = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  for (const k of kinds) {
    const idx = valid.map((p, i) => ({ p, i })).filter(({ p }) => (p.kind ?? "BODILY") === k);
    if (idx.length === 0) continue;
    const { limit, source } = limitOf(k);
    const paidTotal = money(idx.reduce((s, { p }) => s + (p.amount ?? 0), 0));

    // Garame (Yönetmelik m.18): toplam tazminat kaza başı limiti aşarsa bu zarar görenin payı
    // = kaza başı limit × kendi tazminatı ÷ toplam tazminat.
    let garame: GrGarameRow | undefined;
    const g = d.garame?.enabled ? (k === "BODILY" ? d.garame.bodily : d.garame.health) : undefined;
    if (g && (g.ownCompensation ?? 0) > 0 && (g.totalCompensation ?? 0) > 0) {
      const tableAcc = tableLimit != null ? money(tableLimit * OTOMOBIL_ACCIDENT_FACTOR) : null;
      const accidentLimit = typeof g.accidentLimit === "number" && g.accidentLimit > 0 ? money(g.accidentLimit) : tableAcc;
      if (accidentLimit != null) {
        const own = money(g.ownCompensation!);
        const total = money(g.totalCompensation!);
        const exceeded = total > accidentLimit;
        const share = exceeded ? money((accidentLimit * own) / total) : null;
        garame = { accidentLimit, accidentLimitSource: accidentLimit === tableAcc ? "TABLE" : "USER", own, total, exceeded, share };
      } else {
        warnings.push(`Garame için kaza başı limit bulunamadı (${GR_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}); garame uygulanmadı.`);
      }
    }
    const garameCap = garame?.share ?? null;
    const cap = limit == null ? garameCap : garameCap == null ? limit : Math.min(limit, garameCap);

    let excess = 0;
    if (cap != null) {
      let remaining = cap;
      for (const { p, i } of [...idx].sort((a, b) => (a.p.date ?? "").localeCompare(b.p.date ?? "") || a.i - b.i)) {
        const amt = money(p.amount ?? 0);
        const counted = money(Math.max(0, Math.min(amt, remaining)));
        remaining = money(remaining - counted);
        const cut = money(amt - counted);
        if (cut > 0) {
          excessByIndex.set(i, cut);
          excess = money(excess + cut);
        }
      }
      if (excess > 0) {
        const which = garameCap != null && garameCap === cap ? `garame payını (${tl(cap)})` : `kaza tarihindeki kişi başı teminat limitini (${tl(cap)})`;
        warnings.push(`${GR_KIND_LABEL[k]} ödemelerinin toplamı (${tl(paidTotal)}) ${which} aşıyor; aşan ${tl(excess)} rücu hesabından çıkarıldı.`);
      }
    }
    if (limit == null) {
      warnings.push(`Kaza tarihindeki kişi başı teminat limiti bulunamadı (${GR_KIND_LABEL[k].toLocaleLowerCase("tr-TR")}); kişi başı limit kontrolü yapılmadı.`);
    }
    teminat.push({ kind: k, limit, limitSource: source, ...(garame ? { garame } : {}), cap, paidTotal, countedTotal: money(paidTotal - excess), excess });
  }

  const payments: GrPaymentResult[] = valid
    .map((p, i) => {
      const amount = money(p.amount ?? 0);
      const limitExcess = excessByIndex.get(i) ?? 0;
      const countedAmount = money(amount - limitExcess);
      const principal = mode === "FAULT" ? money(countedAmount * (driverFault / 100)) : countedAmount;
      const start = fromLawsuit ? d.interest?.lawsuitDate : p.date;
      const acc = start && endDate ? accrueInterest(principal, start, endDate, rates, warnings) : { interest: 0, segments: [] };
      let limitation: GrPaymentResult["limitation"];
      if (years && suitDate) {
        const limStart = limFrom === "EVENT" ? d.eventDate : p.date;
        if (limStart) {
          const deadline = addYears(limStart, years);
          limitation = { start: limStart, deadline, expired: suitDate > deadline };
          if (limitation.expired) {
            warnings.push(
              `${p.notes?.trim() || "Ödeme"} (${trDate(p.date)}) için ${years} yıllık süre ${trDate(deadline)} tarihinde dolmuş görünüyor; takip / dava tarihi ${trDate(suitDate)}.`
            );
          }
        }
      }
      return { notes: p.notes, date: p.date, kind: p.kind ?? "BODILY", amount, limitExcess, countedAmount, principal, interestStart: start, interest: acc.interest, segments: acc.segments, ...(limitation ? { limitation } : {}) };
    });

  return {
    mode,
    driverFault,
    defendants: (d.defendants ?? []).map((x) => ({ role: x.role, name: defendantName(x) })),
    interestType,
    manualRate: interestType === "MANUAL" ? d.interest?.manualRate : undefined,
    interestFromLawsuit: fromLawsuit,
    lawsuitDate: fromLawsuit ? d.interest?.lawsuitDate : undefined,
    endDate,
    payments,
    limitationYears: years,
    limitationFrom: years ? limFrom : undefined,
    suitDate: years ? suitDate : undefined,
    teminat,
    warnings,
  };
}

/** Ekranda ve raporda yazılan ara adımlar (bir ödeme için). */
export function grExplainLines(p: GrPaymentResult, r: GrResult, fmt: (n: number) => string): string[] {
  const lines: string[] = [];
  if (p.limitExcess > 0) {
    lines.push(`Teminat limitini aşan kısım hesaptan çıkarıldı: ${fmt(p.amount)} − ${fmt(p.limitExcess)} = ${fmt(p.countedAmount)}`);
  }
  if (r.mode === "FAULT") {
    lines.push(`Sürücünün kusuru oranında: ${fmt(p.countedAmount)} × %${r.driverFault.toLocaleString("tr-TR")} = ${fmt(p.principal)}`);
  } else {
    lines.push(`${p.limitExcess > 0 ? "Hesaba alınan tutarın" : "Ödenen tutarın"} tamamı: ${fmt(p.countedAmount)}`);
  }
  for (const d of r.defendants) lines.push(`${d.name} — birlikte sorumlu olduğu tutar: ${fmt(p.principal)}`);
  return lines;
}
