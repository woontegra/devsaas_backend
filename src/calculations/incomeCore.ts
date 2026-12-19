import { getNetMinWageForDate } from "../data/netMinWage.js";
import { AGI_LAST_DATE, agiBoundaryDates, agiForDate, singleAgiForDate, type AgiFamily } from "../data/agi.js";
import { roundMoney } from "./trafficInjury/money.js";

/**
 * Bir tarihteki aylık gelirin bileşenleri (cetvel ve raporda gösterim için).
 * - minWage: kullanılan net asgari ücret (agiExcluded ise AGİ hariç tutar)
 * - coefficient: katsayı modunda katsayı
 * - agi: eklenen AGİ (yoksa 0)
 * - passive: pasif dönem (gelir yalnız net asgari ücret)
 */
export interface IncomeDetail {
  minWage: number;
  coefficient: number | null;
  agi: number;
  agiExcluded: boolean;
  passive: boolean;
}

export interface IncomeBreakdown extends IncomeDetail {
  monthly: number;
}

/** Net asgari ücret; 31.12.2021 ve öncesinde bekâr AGİ'si çıkarılmış tutar. */
export function netMinWageExAgi(date: string): number | null {
  const net = getNetMinWageForDate(date);
  if (net == null) return null;
  return date <= AGI_LAST_DATE ? roundMoney(net - singleAgiForDate(date)) : net;
}

/** Kullanıcının seçtiği AGİ aile durumu; geçersizse null (bekâr AGİ'si dahil rakam kullanılır). */
export function resolveAgiFamily(raw: unknown): AgiFamily | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { maritalStatus?: unknown; childCount?: unknown };
  const ms = r.maritalStatus;
  if (ms !== "SINGLE" && ms !== "MARRIED_SPOUSE_WORKING" && ms !== "MARRIED_SPOUSE_NOT_WORKING") return null;
  const kids = typeof r.childCount === "number" && Number.isFinite(r.childCount) && r.childCount > 0 ? Math.floor(r.childCount) : 0;
  return { maritalStatus: ms, childCount: kids };
}

export interface IncomeRuleOptions {
  /** minWage | coefficient | fixed | average (ölümde eski çalışmıyor geliri fixed gibi) */
  mode: string;
  /** Katsayı modunda kullanıcının katsayısı; diğer modlarda gelir / kaza tarihi asgari ücreti */
  coefficient: number;
  family: AgiFamily | null;
  passiveStart: string | null;
  fallbackMonthly: number;
  warnings: string[];
}

/**
 * Gelir kuralları:
 * - Pasif dönemde (passiveStart ve sonrası) seçilen gelir türünden bağımsız olarak net asgari ücret;
 *   31.12.2021 ve öncesine düşen kısımda AGİ hariç net asgari ücret.
 * - Katsayı, 31.12.2021 ve öncesi: AGİ hariç net asgari ücret × katsayı + AGİ
 *   (aile durumu seçilmemişse bekâr AGİ'si).
 * - Asgari ücret, 31.12.2021 ve öncesi, aile durumu seçilmişse: AGİ hariç net asgari ücret + o ailenin AGİ'si;
 *   seçilmemişse bekâr AGİ'si dahil net asgari ücret (eskisi gibi).
 * - Sabit ücret ve ortalama gelir, 31.12.2021 ve öncesi: tutar AGİ hariç girilir; katsayı gibi
 *   (tutar / kaza tarihindeki AGİ hariç net asgari ücret) uygulanır ve AGİ eklenir.
 * - Diğer durumlar eskisi gibi.
 */
export function createIncomeRules(opts: IncomeRuleOptions) {
  const { mode, coefficient, family, passiveStart, fallbackMonthly, warnings } = opts;

  const breakdown = (date: string, phase?: "ACTIVE" | "PASSIVE"): IncomeBreakdown => {
    const passive = phase ? phase === "PASSIVE" : !!passiveStart && date >= passiveStart;
    const net = getNetMinWageForDate(date);
    if (net == null) {
      warnings.push(`Tarih (${date}) için net asgari ücret dönemi bulunamadı; kaza tarihi geliri kullanıldı.`);
      return { monthly: fallbackMonthly, minWage: fallbackMonthly, coefficient: null, agi: 0, agiExcluded: false, passive };
    }
    const pre = date <= AGI_LAST_DATE;
    const exAgi = netMinWageExAgi(date) ?? net;

    if (passive) {
      const base = pre ? exAgi : net;
      return { monthly: base, minWage: base, coefficient: null, agi: 0, agiExcluded: pre, passive: true };
    }
    if (mode === "minWage") {
      if (pre && family) {
        const agi = agiForDate(date, family);
        return { monthly: roundMoney(exAgi + agi), minWage: exAgi, coefficient: null, agi, agiExcluded: true, passive: false };
      }
      return { monthly: net, minWage: net, coefficient: null, agi: 0, agiExcluded: false, passive: false };
    }
    // Katsayı, sabit ücret ve ortalama gelir: tutar AGİ hariç girilir; 2021 ve öncesinde AGİ ayrıca eklenir.
    if (mode === "coefficient" || mode === "fixed" || mode === "average") {
      const shownCoef = mode === "coefficient" ? coefficient : null;
      if (pre) {
        const agi = family ? agiForDate(date, family) : singleAgiForDate(date);
        const scaled = roundMoney(exAgi * coefficient);
        return { monthly: roundMoney(scaled + agi), minWage: exAgi, coefficient: shownCoef, agi, agiExcluded: true, passive: false };
      }
      return { monthly: roundMoney(net * coefficient), minWage: net, coefficient: shownCoef, agi: 0, agiExcluded: false, passive: false };
    }
    // Eski kayıt (ölüm, çalışmıyor geliri): eskisi gibi.
    return { monthly: roundMoney(net * coefficient), minWage: net, coefficient: null, agi: 0, agiExcluded: false, passive: false };
  };

  /** Dönem bölme sınırları: pasif başlangıç ve (gerekirse) 01.05.2015 AGİ değişimi. */
  const boundaries = (start: string, end: string): string[] => {
    const out: string[] = [];
    if (passiveStart && passiveStart > start && passiveStart <= end) out.push(passiveStart);
    const agiMatters = mode === "coefficient" || mode === "fixed" || mode === "average" || (mode === "minWage" && !!family);
    if (agiMatters) out.push(...agiBoundaryDates(start, end, family));
    return out;
  };

  return { breakdown, boundaries };
}

/** Satıra eklenecek gelir ayrıntısı. */
export function incomeDetailOf(b: IncomeBreakdown): IncomeDetail {
  return { minWage: b.minWage, coefficient: b.coefficient, agi: b.agi, agiExcluded: b.agiExcluded, passive: b.passive };
}
