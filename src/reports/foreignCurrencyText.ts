/** Yabancı para birimiyle hesap — rapor metinleri (yalnız görüntüleme). */
import { resolveForeignCurrency, type ResolvedForeign } from "../calculations/foreignCurrency.js";
import type { ForeignCurrencySettings } from "../calculations/foreignCurrency.js";

const DATIVE: Record<string, string> = { EUR: "Euro'ya", USD: "ABD Doları'na", GBP: "İngiliz Sterlini'ne" };

function n2(v: number): string {
  return v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function n4(v: number): string {
  return v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}
function trDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

export function reportForeign(d: { foreignCurrency?: ForeignCurrencySettings | null; common?: { calculationDate?: string } }): ResolvedForeign | null {
  return resolveForeignCurrency(d);
}

/** Rapordaki tüm "TL" birimlerini seçilen para biriminin simgesiyle değiştirir. */
export function mapCurrencyStrings<T>(value: T, symbol: string): T {
  if (typeof value === "string") return value.replace(/\bTL\b/g, symbol) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => mapCurrencyStrings(v, symbol)) as unknown as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = mapCurrencyStrings(v, symbol);
    return out as T;
  }
  return value;
}

/**
 * Rapor notu. limitInForeign: hesapta kullanılan (çevrilmiş) ZMTS kişi başı limiti; verilirse TL karşılığıyla yazılır.
 */
export function foreignCurrencyNotes(fx: ResolvedForeign, limitInForeign?: number | null): string[] {
  const s = fx.symbol;
  const out: string[] = [`Hesap ${fx.name} (${s}) üzerinden yapılmış, Türk lirası karşılığı hesaplanmamıştır.`];
  if (fx.passiveMonthly > 0) {
    out.push(`Pasif dönem aylık geliri ${n2(fx.passiveMonthly)} ${s} olarak girilmiştir.`);
  }
  if (fx.rate) {
    const src = fx.rateAuto ? "TCMB döviz alış kuru" : "kullanıcı tarafından girilen kur";
    out.push(
      `Türk lirası olarak girilen sigorta şirketi ödemeleri ve limitleri ile Türk asgari ücreti üzerinden bulunan tutarlar, ${trDate(fx.rateDate)} tarihli 1 ${s} = ${n4(fx.rate)} TL kuruyla (${src}) ${DATIVE[fx.code]} çevrilmiştir.`
    );
    if (limitInForeign != null && limitInForeign > 0) {
      out.push(
        `ZMTS kişi başı limiti ${n2(Math.round(limitInForeign * fx.rate))} TL olup, 1 ${s} = ${n4(fx.rate)} TL kuruyla ${n2(limitInForeign)} ${s} karşılığı esas alınmıştır.`
      );
    }
  }
  return out;
}
