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
 */
import { ADVANCE_INTEREST_RATE_PERIODS } from "../data/advanceInterestRates.js";
import { LEGAL_INTEREST_RATE_PERIODS } from "../data/legalInterestRates.js";
import { accrueInterest, type SgkInterestSegment } from "./sgkRecourse.js";

export type GrDefendantRole = "OPERATOR" | "DRIVER" | "THIEF";
export type GrReason = "UNINSURED" | "STOLEN" | "OTHER";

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
  payments?: Array<{ id: string; notes?: string; date?: string; amount?: number }>;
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
  amount: number;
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
  });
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

  const payments: GrPaymentResult[] = (d.payments ?? [])
    .filter((p) => (p.amount ?? 0) > 0)
    .map((p) => {
      const amount = money(p.amount ?? 0);
      const principal = mode === "FAULT" ? money(amount * (driverFault / 100)) : amount;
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
      return { notes: p.notes, date: p.date, amount, principal, interestStart: start, interest: acc.interest, segments: acc.segments, ...(limitation ? { limitation } : {}) };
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
    warnings,
  };
}

/** Ekranda ve raporda yazılan ara adımlar (bir ödeme için). */
export function grExplainLines(p: GrPaymentResult, r: GrResult, fmt: (n: number) => string): string[] {
  const lines: string[] = [];
  if (r.mode === "FAULT") {
    lines.push(`Sürücünün kusuru oranında: ${fmt(p.amount)} × %${r.driverFault.toLocaleString("tr-TR")} = ${fmt(p.principal)}`);
  } else {
    lines.push(`Ödenen tutarın tamamı: ${fmt(p.amount)}`);
  }
  for (const d of r.defendants) lines.push(`${d.name} — birlikte sorumlu olduğu tutar: ${fmt(p.principal)}`);
  return lines;
}
