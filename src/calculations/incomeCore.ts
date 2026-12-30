import { getNetMinWageForDate, NET_MIN_WAGE_PERIODS } from "../data/netMinWage.js";
import { foreignPeriodAmount } from "./foreignCurrency.js";
import { getGrossMinWageForDate } from "../data/grossMinWage.js";
import { computeMonthlyNet, isGrossToNetYearSupported } from "../data/grossToNet.js";
import { AGI_LAST_DATE, agiBoundaryDates, agiForDate, singleAgiForDate, type AgiFamily } from "../data/agi.js";
import { roundMoney } from "./trafficInjury/money.js";
import { addDaysIso } from "./trafficInjury/dateUtils.js";
import type { WagePeriodRow } from "./types.js";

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
  /** Brüt katsayıda: o dönemin brüt asgari ücreti ve brüt asgari × katsayı ile bulunan brüt ücret */
  grossMinWage?: number;
  grossWage?: number;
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

/** "AGİ eklenmesin" seçildi mi (ev hanımı / hiç çalışmayan)? */
export function isAgiDisabled(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && (raw as { maritalStatus?: unknown }).maritalStatus === "NO_AGI";
}

/** Raporda kullanılacak cümle (31.12.2021 ve öncesine düşen dönem varsa). */
export const NO_AGI_REPORT_SENTENCE =
  "Zarar görenin çalışmadığı (ev hanımı) kabul edildiğinden, asgari geçim indirimi bir çalışmanın karşılığı olduğundan hesaba katılmamış, 31.12.2021 ve öncesi dönemler AGİ hariç net asgari ücret üzerinden hesaplanmıştır.";

/** Kullanıcının seçtiği AGİ aile durumu; geçersizse null (bekâr AGİ'si dahil rakam kullanılır). */
export function resolveAgiFamily(raw: unknown): AgiFamily | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { maritalStatus?: unknown; childCount?: unknown };
  const ms = r.maritalStatus;
  if (ms === "NO_AGI") return { maritalStatus: "NO_AGI", childCount: 0 };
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
  /** Katsayı modunda dayanak: NET (varsayılan) ya da GROSS (brüt asgari × katsayı → net) */
  coefficientBasis?: "NET" | "GROSS";
  /** Dönem dönem ücret modu: girilen dönemler */
  wagePeriods?: WagePeriodRow[];
  /** Yabancı para birimiyle hesap: aktif ve pasif aylık gelir sabit (Türk asgari ücretine bağlanmaz, AGİ yok). */
  foreign?: { active: number; passive: number } | null;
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
  const grossBasis = mode === "coefficient" && opts.coefficientBasis === "GROSS";
  const warnedYears = new Set<number>();
  const wageRows = (opts.wagePeriods ?? [])
    .filter((r) => r && r.startDate && r.endDate && r.startDate <= r.endDate && r.amount > 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  /** Satırın o tarihteki net tutarı (31.12.2021 ve öncesinde AGİ hariç). Brüt, o ayın vergisiyle nete çevrilir. */
  const rowNet = (r: WagePeriodRow, date: string): number => {
    if (r.amountKind !== "gross") return r.amount;
    const year = Number(date.slice(0, 4));
    if (!isGrossToNetYearSupported(year) && !warnedYears.has(year)) {
      warnedYears.add(year);
      warnings.push(`${year} yılı için brütten nete vergi tablosu yok; en yakın yılın tablosu kullanıldı.`);
    }
    return computeMonthlyNet(r.amount, year, Number(date.slice(5, 7)));
  };
  /** Satırın asgari ücrete oranı (katsayı): satır dışında kalan tarihlerde kullanılır. */
  const rowCoefficient = (r: WagePeriodRow, refDate: string): number => {
    const net = getNetMinWageForDate(refDate);
    if (net == null) return 1;
    const base = refDate <= AGI_LAST_DATE ? netMinWageExAgi(refDate) ?? net : net;
    return base > 0 ? Math.round((rowNet(r, refDate) / base) * 10000) / 10000 : 1;
  };

  const breakdown = (date: string, phase?: "ACTIVE" | "PASSIVE"): IncomeBreakdown => {
    const passive = phase ? phase === "PASSIVE" : !!passiveStart && date >= passiveStart;
    if (opts.foreign) {
      // Dönem dönem ücret (yabancı para): dönemin tutarı; son dönemden sonra son tutar sabit.
      const periodAmount = !passive && mode === "periods" ? foreignPeriodAmount(wageRows, date) : null;
      const m = passive ? opts.foreign.passive : periodAmount ?? opts.foreign.active;
      return { monthly: m, minWage: m, coefficient: null, agi: 0, agiExcluded: false, passive };
    }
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
    // Dönem dönem ücret: tarihi kapsayan satırın ücreti doğrudan; satır dışında kalan tarihte
    // önceki satırın (yoksa ilk satırın) asgari ücrete oranı katsayı olarak uygulanır.
    if (mode === "periods") {
      const row = wageRows.find((r) => r.startDate <= date && date <= r.endDate);
      if (row) {
        const netEx = rowNet(row, date);
        if (pre) {
          const agi = family ? agiForDate(date, family) : singleAgiForDate(date);
          return { monthly: roundMoney(netEx + agi), minWage: exAgi, coefficient: null, agi, agiExcluded: true, passive: false };
        }
        return { monthly: roundMoney(netEx), minWage: net, coefficient: null, agi: 0, agiExcluded: false, passive: false };
      }
      const prev = [...wageRows].reverse().find((r) => r.endDate < date);
      const ref = prev ?? wageRows[0];
      if (ref) {
        const k = rowCoefficient(ref, prev ? ref.endDate : ref.startDate);
        if (pre) {
          const agi = family ? agiForDate(date, family) : singleAgiForDate(date);
          return { monthly: roundMoney(roundMoney(exAgi * k) + agi), minWage: exAgi, coefficient: k, agi, agiExcluded: true, passive: false };
        }
        return { monthly: roundMoney(net * k), minWage: net, coefficient: k, agi: 0, agiExcluded: false, passive: false };
      }
      return { monthly: net, minWage: net, coefficient: null, agi: 0, agiExcluded: false, passive: false };
    }
    // Brüt katsayı: brüt asgari ücret × katsayı = brüt ücret, o dönemin primleri ve vergileriyle nete çevrilir.
    // 2021 ve öncesinde net AGİ hariç çıkar; AGİ ayrıca eklenir.
    if (grossBasis) {
      const grossMin = getGrossMinWageForDate(date);
      if (grossMin != null) {
        const year = Number(date.slice(0, 4));
        const month = Number(date.slice(5, 7));
        if (!isGrossToNetYearSupported(year) && !warnedYears.has(year)) {
          warnedYears.add(year);
          warnings.push(`${year} yılı için brütten nete vergi tablosu yok; en yakın yılın tablosu kullanıldı.`);
        }
        const grossWage = roundMoney(grossMin * coefficient);
        // Katsayı 1 ise o dönemin resmi net asgari ücreti kullanılır (yuvarlama farkı olmasın).
        const netExAgi = Math.abs(coefficient - 1) < 1e-9 ? (pre ? exAgi : net) : computeMonthlyNet(grossWage, year, month);
        if (pre) {
          const agi = family ? agiForDate(date, family) : singleAgiForDate(date);
          return { monthly: roundMoney(netExAgi + agi), minWage: exAgi, coefficient, agi, agiExcluded: true, passive: false, grossMinWage: grossMin, grossWage };
        }
        return { monthly: netExAgi, minWage: net, coefficient, agi: 0, agiExcluded: false, passive: false, grossMinWage: grossMin, grossWage };
      }
      warnings.push(`Tarih (${date}) için brüt asgari ücret bulunamadı; net katsayı ile hesaplandı.`);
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
    const agiMatters =
      !opts.foreign &&
      (mode === "coefficient" || mode === "fixed" || mode === "average" || mode === "periods" || (mode === "minWage" && !!family));
    if (agiMatters) out.push(...agiBoundaryDates(start, end, family));
    // Dönem dönem ücret: her satırın başı ve bitişinin ertesi günü dönem sınırıdır.
    if (mode === "periods") {
      for (const r of wageRows) {
        for (const d of [r.startDate, addDaysIso(r.endDate, 1)]) {
          if (d > start && d <= end) out.push(d);
        }
      }
    }
    return out;
  };

  return { breakdown, boundaries };
}

/** Satıra eklenecek gelir ayrıntısı. */
export function incomeDetailOf(b: IncomeBreakdown): IncomeDetail {
  return {
    minWage: b.minWage,
    coefficient: b.coefficient,
    agi: b.agi,
    agiExcluded: b.agiExcluded,
    passive: b.passive,
    ...(b.grossMinWage != null ? { grossMinWage: b.grossMinWage, grossWage: b.grossWage } : {}),
  };
}

/**
 * İşleyecek dönem geliri için esas tarih: asgari ücreti programın tablosunda belli olan yıllarda
 * o dönemin kendi tarihi (o yılın ücreti), tablodaki son yıldan sonra tablodaki son gün (son bilinen ücret).
 * Hesap tarihinden önce olamaz.
 */
export function futureIncomeRefDate(calcDate: string, segmentStart: string): string {
  const last = NET_MIN_WAGE_PERIODS[NET_MIN_WAGE_PERIODS.length - 1]?.endDate ?? segmentStart;
  const ref = segmentStart <= last ? segmentStart : last;
  return ref < calcDate ? calcDate : ref;
}
