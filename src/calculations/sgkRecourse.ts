/**
 * SGK rücu: SGK'nın ödediği kalemlerin (peşin sermaye değeri, geçici iş göremezlik ödeneği, tedavi gideri,
 * cenaze ödeneği) davalılardan istenebilecek kısmı ve her kalemin kendi faizi.
 *
 * Paylar:
 *   İşveren payı     = tutar × işveren kusuru
 *   Üçüncü kişi payı = (tutar ÷ 2) × kusur  (PSD'de her zaman; diğer kalemlerde "yarısı" seçilirse)
 * Sorumluluk:
 *   Yalnız kendi kusurundan: her davalı kendi payından sorumlu.
 *   Birlikte (müteselsil):  işveren tüm payların toplamından; üçüncü kişi (yarı) tutar × tüm davalıların
 *                           toplam kusurundan sorumlu (Yargıtay 10. HD 2024/1743 E.).
 * Faiz: her kalemin kendi tarihinden (ya da dava tarihinden) bitiş tarihine kadar; yasal faiz ve avans
 * faizi dönem dönem, elle oran sabit. Formül: anapara × oran × gün / 36500.
 */
import { ADVANCE_INTEREST_RATE_PERIODS } from "../data/advanceInterestRates.js";
import { LEGAL_INTEREST_RATE_PERIODS, type LegalInterestRatePeriod } from "../data/legalInterestRates.js";
import { psdDeductionParts, resolveShareRule, type PsdParty, type PsdRuleResult } from "./psdRule.js";
import type { SgkRecourseBlock, SgkRecourseCategory, SgkRecourseCategoryKey } from "./types.js";
import { calendarDaysBetween } from "./trafficInjury/calendarDayCount.js";
import { addDaysIso, minIso } from "./trafficInjury/dateUtils.js";
import { roundMoney } from "./trafficInjury/money.js";

export const SGK_CATEGORY_LABEL: Record<SgkRecourseCategoryKey, string> = {
  psd: "Peşin sermaye değeri",
  tempAid: "Geçici iş göremezlik ödeneği",
  treatment: "Tedavi gideri",
  funeralAid: "Cenaze ödeneği",
};

export const SGK_INTEREST_LABEL: Record<"LEGAL" | "ADVANCE" | "MANUAL", string> = {
  LEGAL: "Yasal faiz",
  ADVANCE: "Avans (ticari) faizi",
  MANUAL: "Elle girilen oran",
};

export interface SgkInterestSegment {
  startDate: string;
  endDate: string;
  days: number;
  ratePercent: number;
  interest: number;
}

export interface SgkLiability {
  name: string;
  /** Bu davalının sorumlu olduğu anapara */
  principal: number;
  interestStart?: string;
  interest: number;
  segments: SgkInterestSegment[];
}

export interface SgkRecourseItemResult {
  notes?: string;
  date?: string;
  amount: number;
  faultApplied: boolean;
  liabilities: SgkLiability[];
}

export interface SgkRecourseCategoryResult {
  key: SgkRecourseCategoryKey;
  label: string;
  rule: PsdRuleResult;
  items: SgkRecourseItemResult[];
  interestType: "LEGAL" | "ADVANCE" | "MANUAL";
  manualRate?: number;
  interestFromLawsuit: boolean;
  lawsuitDate?: string;
  endDate: string;
  /** Tedavi gideri: iş kazası değil — hesaba girmedi */
  excluded?: boolean;
  /** Hesaplanan tutar (faiz hariç): davalılardan istenebilecek anapara */
  calculatedAmount: number;
  /** SGK'nın dava ile talep ettiği tutar (girildiyse) */
  claimedAmount?: number;
}

export interface SgkRecourseResult {
  categories: SgkRecourseCategoryResult[];
  /** Üst sınır: işçinin (hak sahiplerinin) isteyebileceği tutar ile SGK'nın PSD olarak istediği */
  ceiling?: { amount: number; psdClaim: number; exceeded: boolean };
}

const money = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number) => `%${(Math.round(n * 100) / 100).toLocaleString("tr-TR")}`;

function isJoint(rule: PsdRuleResult): boolean {
  return (
    rule.jointLiability === true &&
    (rule.employerFault ?? 0) > 0 &&
    ((rule.thirdFault ?? 0) > 0 || (rule.externalFault ?? 0) > 0)
  );
}

/** Kalem tutarına göre her davalının sorumlu olduğu anapara. */
export function recourseLiabilities(amount: number, rule: PsdRuleResult): Array<{ name: string; principal: number }> {
  const p = psdDeductionParts(amount, rule);
  if (!isJoint(rule)) {
    return p.items.filter((i) => i.role !== "EXTERNAL").map((i) => ({ name: i.name, principal: i.amount }));
  }
  const defendantFault = (rule.employerFault ?? 0) + (rule.thirdFault ?? 0);
  return p.items
    .filter((i) => i.role !== "EXTERNAL")
    .map((i) =>
      i.role === "EMPLOYER"
        ? { name: i.name, principal: p.total }
        : { name: i.name, principal: money(i.base * (defendantFault / 100)) }
    );
}

function shareLabel(name: string, role: string): string {
  const lower = name.toLocaleLowerCase("tr-TR");
  if (role === "EMPLOYER") return lower.includes("işveren") ? `${name} payı` : `${name} (işveren) payı`;
  if (role === "THIRD_PARTY") return lower.includes("üçüncü kişi") ? `${name} payı` : `${name} (üçüncü kişi) payı`;
  if (role === "EXTERNAL") return "Dava dışı kusurun payı";
  return `${name} payı`;
}

/** Ekranda ve raporda yazılan ara adımlar. */
export function recourseExplainLines(
  amount: number,
  rule: PsdRuleResult,
  fmt: (n: number) => string,
  subject: string,
  faultApplied = false
): string[] {
  if (faultApplied) return [`SGK'nın kusur oranını uyguladığı tutar (olduğu gibi istenir): ${fmt(amount)}`];
  const p = psdDeductionParts(amount, rule);
  if (p.items.length === 0) return ["Kusurlu davalı bulunmadığından istenecek tutar yok."];
  const lines: string[] = [];
  let halfWritten = false;
  p.items.forEach((i, k) => {
    if (rule.shares[k]?.halved && !halfWritten) {
      lines.push(`${subject}nin yarısı: ${fmt(amount)} ÷ 2 = ${fmt(p.half)}`);
      halfWritten = true;
    }
    lines.push(`${shareLabel(i.name, i.role)}: ${fmt(i.base)} × ${pct(i.faultRate)} = ${fmt(i.amount)}`);
  });
  if (isJoint(rule)) {
    const defendantFault = (rule.employerFault ?? 0) + (rule.thirdFault ?? 0);
    for (const i of p.items) {
      if (i.role === "EMPLOYER") {
        lines.push(
          `${i.name} — birlikte sorumlu olduğu tutar: ${p.items.map((x) => fmt(x.amount)).join(" + ")} = ${fmt(p.total)}`
        );
      } else if (i.role === "THIRD_PARTY") {
        lines.push(
          `${i.name} — birlikte sorumlu olduğu tutar: ${fmt(i.base)} × ${pct(defendantFault)} (tüm davalıların kusuru) = ${fmt(
            money(i.base * (defendantFault / 100))
          )}`
        );
      }
    }
  }
  return lines;
}

/** Anaparaya başlangıçtan bitişe kadar faiz; oran tablosu dönem dönem, elle oran sabit. */
export function accrueInterest(
  principal: number,
  start: string,
  end: string,
  rates: LegalInterestRatePeriod[] | number,
  warnings: string[]
): { interest: number; segments: SgkInterestSegment[] } {
  if (!(principal > 0) || !start || !end || start >= end || calendarDaysBetween(start, end) === 0) {
    return { interest: 0, segments: [] };
  }
  if (typeof rates === "number") {
    const days = calendarDaysBetween(start, end);
    const interest = roundMoney((principal * rates * days) / 36500);
    return { interest, segments: [{ startDate: start, endDate: end, days, ratePercent: rates, interest }] };
  }
  const segments: SgkInterestSegment[] = [];
  let cursor = start;
  let total = 0;
  while (cursor < end) {
    const period = rates.find((p) => cursor >= p.startDate && (p.endDate == null || cursor <= p.endDate));
    if (!period) {
      warnings.push(`Faiz oranı tanımlı değil (${cursor}); bu tarihten sonrası için faiz hesaplanamadı.`);
      break;
    }
    const periodEnd = period.endDate ?? end;
    const segEnd = minIso(end, periodEnd);
    const days = segEnd < end ? calendarDaysBetween(cursor, addDaysIso(segEnd, 1)) : calendarDaysBetween(cursor, segEnd);
    if (days > 0) {
      const interest = roundMoney((principal * period.annualRatePercent * days) / 36500);
      segments.push({ startDate: cursor, endDate: segEnd, days, ratePercent: period.annualRatePercent, interest });
      total += interest;
    }
    if (segEnd >= end) break;
    cursor = addDaysIso(segEnd, 1);
  }
  return { interest: roundMoney(total), segments };
}

export function sgkCategoryRule(
  key: SgkRecourseCategoryKey,
  cat: SgkRecourseCategory | undefined,
  parties: PsdParty[],
  externalFaultRate: number
): PsdRuleResult {
  return resolveShareRule(parties, externalFaultRate, {
    roles: cat?.roles,
    joint: cat?.jointLiability ?? null,
    thirdHalf: key === "psd" ? true : cat?.mode === "HALF",
  });
}

export function calculateSgkRecourse(
  block: SgkRecourseBlock | undefined,
  ctx: {
    death: boolean;
    parties: PsdParty[];
    externalFaultRate: number;
    calculationDate: string;
    /** İşçinin (hak sahiplerinin) isteyebileceği tutar */
    ceilingAmount?: number;
  },
  warnings: string[]
): SgkRecourseResult | undefined {
  if (!block) return undefined;
  const keys: SgkRecourseCategoryKey[] = ctx.death ? ["psd", "tempAid", "treatment", "funeralAid"] : ["psd", "tempAid", "treatment"];
  const categories: SgkRecourseCategoryResult[] = [];
  let psdClaim = 0;
  for (const key of keys) {
    const cat = block[key];
    const items = (cat?.items ?? []).filter((i) => typeof i.amount === "number" && i.amount > 0);
    if (items.length === 0) continue;
    const rule = sgkCategoryRule(key, cat, ctx.parties, ctx.externalFaultRate);
    const interestType = cat?.interest?.type ?? "LEGAL";
    const fromLawsuit = cat?.interest?.start === "LAWSUIT_DATE";
    const endDate = cat?.interest?.endDate || ctx.calculationDate;
    const rates =
      interestType === "MANUAL"
        ? Math.max(0, cat?.interest?.manualRate ?? 0)
        : interestType === "ADVANCE"
          ? ADVANCE_INTEREST_RATE_PERIODS
          : LEGAL_INTEREST_RATE_PERIODS;
    const excluded = key === "treatment" && cat?.notWorkAccident === true;
    const itemResults: SgkRecourseItemResult[] = items.map((it) => {
      const amount = money(it.amount ?? 0);
      const faultApplied = it.faultApplied === true;
      if (excluded) return { notes: it.notes, date: it.date, amount, faultApplied, liabilities: [] };
      const base = faultApplied
        ? [{ name: "Davalılar", principal: amount }]
        : recourseLiabilities(amount, rule);
      if (key === "psd") {
        psdClaim += faultApplied ? amount : psdDeductionParts(amount, rule).total;
      }
      const start = fromLawsuit ? cat?.interest?.lawsuitDate : it.date;
      const liabilities = base.map((l) => {
        const acc = start ? accrueInterest(l.principal, start, endDate, rates, warnings) : { interest: 0, segments: [] };
        return { ...l, interestStart: start, interest: acc.interest, segments: acc.segments };
      });
      return { notes: it.notes, date: it.date, amount, faultApplied, liabilities };
    });
    // Hesaplanan (faiz hariç): birlikte sorumlulukta en geniş sorumluluk, değilse payların toplamı.
    const joint = isJoint(rule);
    const calculatedAmount = excluded
      ? 0
      : money(
          itemResults.reduce((s, it) => {
            const ps = it.liabilities.map((l) => l.principal);
            return s + (ps.length === 0 ? 0 : joint ? Math.max(...ps) : ps.reduce((a, b) => a + b, 0));
          }, 0)
        );
    const claimed = typeof cat?.claimedAmount === "number" && cat.claimedAmount > 0 ? money(cat.claimedAmount) : undefined;
    categories.push({
      key,
      label: SGK_CATEGORY_LABEL[key],
      calculatedAmount,
      ...(claimed != null ? { claimedAmount: claimed } : {}),
      rule,
      items: itemResults,
      interestType,
      manualRate: interestType === "MANUAL" ? cat?.interest?.manualRate : undefined,
      interestFromLawsuit: fromLawsuit,
      lawsuitDate: fromLawsuit ? cat?.interest?.lawsuitDate : undefined,
      endDate,
      ...(excluded ? { excluded: true } : {}),
    });
  }
  if (categories.length === 0) return undefined;
  const ceiling =
    typeof ctx.ceilingAmount === "number" && psdClaim > 0
      ? { amount: money(ctx.ceilingAmount), psdClaim: money(psdClaim), exceeded: psdClaim > ctx.ceilingAmount + 0.005 }
      : undefined;
  if (ceiling?.exceeded) {
    warnings.push("SGK'nın peşin sermaye değeri olarak istediği tutar, sigortalının (hak sahiplerinin) isteyebileceği tutarı aşıyor; aşan kısım istenemez.");
  }
  return { categories, ...(ceiling ? { ceiling } : {}) };
}

/** SGK rücu girişlerinin denetimi: tarih, rol/müteselsil seçimi, faiz seçimleri. */
export function validateSgkRecourseBlock(
  block: SgkRecourseBlock | undefined,
  ctx: { death: boolean; parties: PsdParty[]; externalFaultRate: number },
  push: (field: string, code: string, message: string) => void
): void {
  if (!block) return;
  const keys: SgkRecourseCategoryKey[] = ctx.death ? ["psd", "tempAid", "treatment", "funeralAid"] : ["psd", "tempAid", "treatment"];
  for (const key of keys) {
    const cat = block[key];
    const items = cat?.items ?? [];
    const label = SGK_CATEGORY_LABEL[key];
    const fromLawsuit = cat?.interest?.start === "LAWSUIT_DATE";
    items.forEach((it, i) => {
      if (typeof it.amount === "number" && it.amount < 0) {
        push(`sgkRecourse.${key}.items[${i}].amount`, "NEGATIVE_AMOUNT", `${label}: tutar negatif olamaz.`);
      }
      if ((it.amount ?? 0) > 0 && !fromLawsuit && !it.date) {
        push(
          `sgkRecourse.${key}.items[${i}].date`,
          "REQUIRED",
          key === "psd" ? `${label}: gelirin onay tarihi girilmelidir.` : `${label}: ödeme tarihi girilmelidir.`
        );
      }
    });
    const needsFault = items.some((it) => (it.amount ?? 0) > 0 && !it.faultApplied);
    if (needsFault && !(key === "treatment" && cat?.notWorkAccident)) {
      const rule = sgkCategoryRule(key, cat, ctx.parties, ctx.externalFaultRate);
      if (rule.missingRoleNames.length > 0) {
        push(`sgkRecourse.${key}.roles`, "REQUIRED", `${label} için ${rule.missingRoleNames.join(", ")} işveren mi üçüncü kişi mi, seçin.`);
      }
      if (rule.missingJoint) {
        push(
          `sgkRecourse.${key}.jointLiability`,
          "REQUIRED",
          `${label} için işveren ile üçüncü kişinin birlikte (müteselsil) mi, yalnız kendi kusurundan mı sorumlu olduğunu seçin.`
        );
      }
    }
    if (items.some((it) => (it.amount ?? 0) > 0)) {
      if (fromLawsuit && !cat?.interest?.lawsuitDate) {
        push(`sgkRecourse.${key}.interest.lawsuitDate`, "REQUIRED", `${label}: faiz için dava tarihi girilmelidir.`);
      }
      if (cat?.interest?.type === "MANUAL") {
        const r = cat.interest.manualRate;
        if (typeof r !== "number" || !Number.isFinite(r) || r <= 0 || r > 1000) {
          push(`sgkRecourse.${key}.interest.manualRate`, "INVALID", `${label}: faiz için sıfırdan büyük bir oran girin.`);
        }
      }
    }
  }
}
