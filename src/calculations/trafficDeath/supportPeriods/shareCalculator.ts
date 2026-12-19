import { SUPPORT_PERIOD_ASSUMPTIONS } from "./config.js";
import type { ShareEntry, SupportFactor, SupportFactorKind } from "./types.js";

export function formatFraction(units: number, total: number): string {
  if (total <= 0 || units <= 0) return "0";
  return `${units}/${total}`;
}

export function formatPayDisplay(
  kind: SupportFactorKind,
  baseUnits: number,
  transferredUnits: number
): string {
  if ((kind === "REAL_MOTHER" || kind === "REAL_FATHER") && transferredUnits > 0) {
    return `${baseUnits}+${transferredUnits}`;
  }
  return String(baseUnits);
}

/** Pay Dağılımı tablosu — pay / dönem toplamı; ebeveyn devri 2/n olarak birleştirilmez */
export function formatShareFraction(
  kind: SupportFactorKind,
  baseUnits: number,
  transferredUnits: number,
  total: number
): string {
  if (total <= 0) return "0";
  if ((kind === "REAL_MOTHER" || kind === "REAL_FATHER") && transferredUnits > 0) {
    return `(${baseUnits}+${transferredUnits})/${total}`;
  }
  return formatFraction(baseUnits, total);
}

/** Bilirkişi raporu yüzde gösterimi — %29, %12,5, %33,33 (en çok 2 ondalık) */
export function formatPercentageTr(percentage: number): string {
  if (Number.isInteger(percentage)) {
    return `%${percentage}`;
  }
  const twoDecimals = Math.round(percentage * 100) / 100;
  const str = twoDecimals.toString().replace(".", ",");
  return `%${str}`;
}

function isHalfStepPercent(value: number): boolean {
  const doubled = value * 2;
  return (
    Math.abs(doubled - Math.round(doubled)) < 1e-6 &&
    Math.abs(value - Math.round(value)) > 1e-6
  );
}

/**
 * Pay birimlerinden bilirkişi raporu yüzdeleri — toplam budget (varsayılan 100).
 * `lastKeys` (anne, baba ve çocuklar) aşağı yuvarlanır (buçuklu oranlar, ör. %12,5 aynen kalır);
 * artan puan geri kalanlara (müteveffa ve eş) paylaştırılır
 * (Yargıtay uygulaması: 1/6 → %16, destek ve eş %34).
 */
export function normalizeReportPercentagesFromUnits(
  items: Array<{ key: string; units: number }>,
  budget = 100,
  lastKeys: ReadonlySet<string> = new Set()
): Record<string, number> {
  if (items.length === 0 || budget <= 0) return {};

  const totalUnits = items.reduce((sum, item) => sum + item.units, 0);
  if (totalUnits <= 0) return {};

  const floored = items.filter((item) => lastKeys.has(item.key));
  const others = items.filter((item) => !lastKeys.has(item.key));
  if (floored.length > 0 && others.length > 0) {
    const out: Record<string, number> = {};
    let used = 0;
    for (const item of floored) {
      const exact = (item.units / totalUnits) * budget;
      const value = isHalfStepPercent(exact) ? Math.round(exact * 10) / 10 : Math.floor(exact + 1e-9);
      out[item.key] = value;
      used += value;
    }
    return { ...out, ...normalizeReportPercentagesFromUnits(others, Math.round((budget - used) * 10) / 10) };
  }

  const exact = items.map((item) => ({
    key: item.key,
    exact: (item.units / totalUnits) * budget,
  }));

  const result: Record<string, number> = {};
  let fixedSum = 0;
  const integerItems: typeof exact = [];

  for (const entry of exact) {
    if (isHalfStepPercent(entry.exact)) {
      result[entry.key] = Math.round(entry.exact * 10) / 10;
      fixedSum += result[entry.key]!;
    } else {
      integerItems.push(entry);
    }
  }

  const integerBudget = budget - fixedSum;
  if (integerItems.length === 0) {
    return result;
  }

  const integerTotal = integerItems.reduce((sum, entry) => sum + entry.exact, 0);
  const floors = integerItems.map((entry) => {
    const scaled = integerTotal > 0 ? (entry.exact / integerTotal) * integerBudget : 0;
    return {
      key: entry.key,
      floor: Math.floor(scaled),
      frac: scaled - Math.floor(scaled),
    };
  });

  let remainder = integerBudget - floors.reduce((sum, entry) => sum + entry.floor, 0);
  floors.sort((a, b) => b.frac - a.frac || a.key.localeCompare(b.key));
  for (let i = 0; i < remainder; i++) {
    floors[i % floors.length]!.floor += 1;
  }

  for (const entry of floors) {
    result[entry.key] = entry.floor;
  }

  return result;
}

function isRedistributionPoolMember(kind: SupportFactorKind): boolean {
  return (
    kind === "DECEASED" ||
    kind === "REAL_SPOUSE" ||
    kind === "REAL_CHILD" ||
    kind === "PROBABLE_SPOUSE" ||
    kind === "PROBABLE_CHILD"
  );
}

function calculatePercentageDistribution(
  factors: SupportFactor[],
  transferredByKey: Map<string, number>
): Record<string, number> {
  if (factors.length === 0) return {};

  const mothers = factors.filter((f) => f.kind === "REAL_MOTHER");
  const fathers = factors.filter((f) => f.kind === "REAL_FATHER");
  const singleParent =
    mothers.length === 1 && fathers.length === 0
      ? mothers[0]!
      : fathers.length === 1 && mothers.length === 0
        ? fathers[0]!
        : null;

  if (singleParent) {
    const parentKey = singleParent.key;
    const transferred = transferredByKey.get(parentKey) ?? 0;
    const parentEffective = singleParent.units + transferred;
    const pool = factors.filter((f) => isRedistributionPoolMember(f.kind));
    const poolWeight = pool.reduce((sum, f) => sum + f.units, 0);
    const totalWeight = parentEffective + poolWeight;

    const rawParentPct =
      totalWeight > 0 ? (parentEffective / totalWeight) * 100 : 0;
    const capPct = SUPPORT_PERIOD_ASSUMPTIONS.singleParentMaxRate * 100;
    const parentPct = Math.min(Math.round(rawParentPct), capPct);
    const poolBudget = 100 - parentPct;

    const poolPercents =
      poolWeight > 0
        ? normalizeReportPercentagesFromUnits(
            pool.map((f) => ({ key: f.key, units: f.units })),
            poolBudget
          )
        : {};

    return { [parentKey]: parentPct, ...poolPercents };
  }

  return normalizeReportPercentagesFromUnits(
    factors.map((f) => ({ key: f.key, units: f.units }))
  );
}

export function buildShareEntries(
  factors: SupportFactor[],
  transferredParentUnits: { mother?: number; father?: number } = {}
): Record<string, ShareEntry> {
  if (factors.length === 0) return {};

  const transferredByKey = new Map<string, number>();
  const mother = factors.find((f) => f.kind === "REAL_MOTHER");
  const father = factors.find((f) => f.kind === "REAL_FATHER");

  if (mother && transferredParentUnits.father) {
    transferredByKey.set(mother.key, transferredParentUnits.father);
  }
  if (father && transferredParentUnits.mother) {
    transferredByKey.set(father.key, transferredParentUnits.mother);
  }

  const percentages = calculatePercentageDistribution(factors, transferredByKey);
  const totalUnits = factors.reduce((sum, f) => {
    return sum + f.units + (transferredByKey.get(f.key) ?? 0);
  }, 0);
  const entries: Record<string, ShareEntry> = {};

  for (const f of factors) {
    const transferredUnits = transferredByKey.get(f.key) ?? 0;
    const baseUnits = f.units;
    const display = formatPayDisplay(f.kind, baseUnits, transferredUnits);
    const percentage = percentages[f.key] ?? 0;

    entries[f.key] = {
      baseUnits,
      transferredUnits,
      display,
      fraction: formatShareFraction(f.kind, baseUnits, transferredUnits, totalUnits),
      rate: percentage / 100,
      percentage,
    };
  }

  return entries;
}

/* ------------------------------------------------------------------
 * Dönemden döneme pay aktarımı (Yargıtay pay esası)
 * - Aileye yeni biri katılınca (evlilik, doğum) paylar birimlere göre baştan dağıtılır
 *   (müteveffa 2, eş 2, çocuk 1, ana/baba 1 + kendisine aktarılan pay).
 * - Çocuk ya da eş destekten çıkınca payı yalnız müteveffa, eş ve kalan çocuklara
 *   birim oranında dağıtılır; ana ve babaya verilmez (onların payı aynen kalır).
 * - Ana ya da babadan biri çıkınca payı diğerine aktarılır; diğeri yoksa müteveffa,
 *   eş ve çocuklara dağıtılır. Aktarılan pay sonraki dönemlerde de korunur.
 * - Tek ebeveyn tavanı (%25) korunur; fazlası müteveffa, eş ve çocuklara dağıtılır.
 * ------------------------------------------------------------------ */

interface Rat {
  n: number;
  d: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function rat(n: number, d = 1): Rat {
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

const ratAdd = (a: Rat, b: Rat) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
const ratSub = (a: Rat, b: Rat) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
const ratMul = (a: Rat, b: Rat) => rat(a.n * b.n, a.d * b.d);
const ratGt = (a: Rat, b: Rat) => a.n * b.d > b.n * a.d;

const isParentKind = (k: SupportFactorKind) => k === "REAL_MOTHER" || k === "REAL_FATHER";

export interface ShareCarry {
  factors: SupportFactor[];
  weights: Map<string, Rat>;
  /** Ebeveyne aktarılmış pay birimi (gösterim: (1+1)/n) */
  transfers: Map<string, number>;
}

function distributeToPool(weights: Map<string, Rat>, amount: Rat, factors: SupportFactor[]): void {
  const pool = factors.filter((f) => isRedistributionPoolMember(f.kind));
  const totalUnits = pool.reduce((s, f) => s + f.units, 0);
  if (totalUnits <= 0) return;
  for (const f of pool) {
    const add = ratMul(amount, rat(f.units, totalUnits));
    weights.set(f.key, ratAdd(weights.get(f.key) ?? rat(0), add));
  }
}

function weightsByUnits(factors: SupportFactor[], transfers: Map<string, number>): Map<string, Rat> {
  const unitsOf = (f: SupportFactor) => f.units + (transfers.get(f.key) ?? 0);
  const total = factors.reduce((s, f) => s + unitsOf(f), 0);
  const w = new Map<string, Rat>();
  for (const f of factors) w.set(f.key, rat(unitsOf(f), total));
  return w;
}

function applySingleParentCap(weights: Map<string, Rat>, factors: SupportFactor[]): void {
  const parents = factors.filter((f) => isParentKind(f.kind));
  if (parents.length !== 1) return;
  const p = parents[0]!;
  const cap = rat(Math.round(SUPPORT_PERIOD_ASSUMPTIONS.singleParentMaxRate * 100), 100);
  const current = weights.get(p.key) ?? rat(0);
  if (ratGt(current, cap)) {
    weights.set(p.key, cap);
    distributeToPool(weights, ratSub(current, cap), factors);
  }
}

/** Önceki dönemin paylarından bu dönemin paylarını üretir. */
export function evolveShares(prev: ShareCarry | null, factors: SupportFactor[]): ShareCarry {
  if (!prev) {
    const transfers = new Map<string, number>();
    const weights = weightsByUnits(factors, transfers);
    applySingleParentCap(weights, factors);
    return { factors, weights, transfers };
  }

  const currentKeys = new Set(factors.map((f) => f.key));
  const prevKeys = new Set(prev.factors.map((f) => f.key));
  const weights = new Map(prev.weights);
  const transfers = new Map(prev.transfers);

  for (const old of prev.factors) {
    if (currentKeys.has(old.key) || old.kind === "DECEASED") continue;
    const share = weights.get(old.key) ?? rat(0);
    weights.delete(old.key);
    const oldTransfer = transfers.get(old.key) ?? 0;
    transfers.delete(old.key);
    if (isParentKind(old.kind)) {
      const other = factors.find((f) => isParentKind(f.kind) && f.kind !== old.kind);
      if (other) {
        weights.set(other.key, ratAdd(weights.get(other.key) ?? rat(0), share));
        transfers.set(other.key, (transfers.get(other.key) ?? 0) + old.units + oldTransfer);
        continue;
      }
    }
    distributeToPool(weights, share, factors);
  }

  const added = factors.some((f) => !prevKeys.has(f.key));
  const finalWeights = added ? weightsByUnits(factors, transfers) : weights;
  // Payı olmayan kalıntıları temizle
  for (const key of [...finalWeights.keys()]) if (!currentKeys.has(key)) finalWeights.delete(key);
  applySingleParentCap(finalWeights, factors);
  return { factors, weights: finalWeights, transfers };
}

/** Kesir ve yüzde gösterimi: dönemdeki bütün paylar ortak paydada yazılır (ör. 12/40). */
export function buildShareEntriesFromCarry(carry: ShareCarry, method: "PAY" | "PERCENT" = "PERCENT"): Record<string, ShareEntry> {
  const { factors, weights, transfers } = carry;
  if (factors.length === 0) return {};
  let lcd = 1;
  for (const f of factors) {
    const w = weights.get(f.key) ?? rat(0);
    lcd = (lcd * w.d) / gcd(lcd, w.d);
  }
  // Birim toplamı ortak paydanın katıysa birim toplamı kullanılır (ör. 1/2 yerine 2/4).
  const totalUnits = factors.reduce((s, f) => s + f.units + (transfers.get(f.key) ?? 0), 0);
  if (totalUnits > lcd && totalUnits % lcd === 0) lcd = totalUnits;
  // Aktarım alan ebeveynin payı (kendi + aktarılan) tam sayı olarak bölünebilsin.
  for (const f of factors) {
    const t = transfers.get(f.key) ?? 0;
    if (!isParentKind(f.kind) || t <= 0) continue;
    const w = weights.get(f.key) ?? rat(0);
    const n = (w.n * lcd) / w.d;
    const parts = f.units + t;
    const k = parts / gcd(n * f.units, parts);
    if (k > 1) lcd *= k;
  }
  const numer = (f: SupportFactor) => {
    const w = weights.get(f.key) ?? rat(0);
    return (w.n * lcd) / w.d;
  };
  // Anne, baba ve çocukların oranı aşağı yuvarlanır; artan puan müteveffa ve eşe gider.
  const flooredKeys = new Set(
    factors.filter((f) => isParentKind(f.kind) || f.kind === "REAL_CHILD" || f.kind === "PROBABLE_CHILD").map((f) => f.key)
  );
  // Pay esası: hesap tablodaki kesirle (birim + aktarılan) / toplam birim, yuvarlamadan yapılır.
  const percentages: Record<string, number> =
    method === "PAY"
      ? Object.fromEntries(factors.map((f) => [f.key, ((f.units + (transfers.get(f.key) ?? 0)) / totalUnits) * 100]))
      : normalizeReportPercentagesFromUnits(
          factors.map((f) => ({ key: f.key, units: numer(f) })),
          100,
          flooredKeys
        );
  const entries: Record<string, ShareEntry> = {};
  for (const f of factors) {
    const transferredUnits = transfers.get(f.key) ?? 0;
    // Ekranda Yargıtay'ın 1-2 pay düzeni gösterilir; hesap (rate) taşınan paylarla yapılır.
    let fraction = `${f.units}/${totalUnits}`;
    if (isParentKind(f.kind) && transferredUnits > 0) {
      fraction = `(${f.units}+${transferredUnits})/${totalUnits}`;
    }
    const percentage = percentages[f.key] ?? 0;
    // Taşınan pay, kesirde yazan (birim + aktarılan) / toplam birimden farklı mı?
    const w = weights.get(f.key) ?? rat(0);
    const differsFromFraction = method === "PERCENT" && w.n * totalUnits !== (f.units + transferredUnits) * w.d;
    entries[f.key] = {
      baseUnits: f.units,
      transferredUnits,
      display: formatPayDisplay(f.kind, f.units, transferredUnits),
      fraction,
      rate: percentage / 100,
      percentage,
      ...(differsFromFraction ? { differsFromFraction: true } : {}),
    };
  }
  return entries;
}

export function activeFactorsToShareMap(factors: SupportFactor[]): Record<string, string> {
  const entries = buildShareEntries(factors);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(entries)) {
    out[k] = v.display;
  }
  return out;
}

export function sumPercentages(shares: Record<string, ShareEntry>): number {
  return Object.values(shares).reduce((sum, entry) => sum + entry.percentage, 0);
}

export function formatAllPercentages(shares: Record<string, ShareEntry>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(shares).map(([key, entry]) => [key, formatPercentageTr(entry.percentage)])
  );
}
