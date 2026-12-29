import type { TrafficInjuryDraft } from "../types.js";
import { zmtsPersonLimitAt } from "../../data/zmtsLimits.js";
import { convertTlAmount, resolveForeignCurrency } from "../foreignCurrency.js";
import { roundMoney } from "./money.js";

/** Trafik Sigortası Genel Şartları A.5(c) değişikliği (RG 04.12.2021, 31679) yürürlük tarihi. */
export const ZMTS_TEMPORARY_IN_LIMIT_FROM = "2021-12-04";

export interface ZmtsLimitCheck {
  /** Kişi başı (sakatlanma) limiti */
  limit: number;
  /** Limit nereden geldi: ödeme satırına girilen ya da tarifeden (kaza / hesap tarihi) */
  limitSource: "PAYMENT" | "ACCIDENT" | "CALCULATION";
  /** Geçici iş göremezlik limitin içinde mi sayıldı */
  temporaryInLimit: boolean;
  /** Seçim kullanıcı tarafından mı yapıldı (yoksa kaza tarihine göre otomatik) */
  temporaryInLimitAuto: boolean;
  /** Limitle karşılaştırılan zarar (kusur ve mahsuplar sonrası) */
  temporaryIncluded: number;
  permanentIncluded: number;
  comparedLoss: number;
  /** Limit içinde kalan (sigortanın sorumlu olduğu) kısım */
  insurerPart: number;
  /** Limiti aşan, sigortadan istenemeyen kısım */
  exceedingPart: number;
  /** Daha önce yapılan ZMTS ödemeleri (yasal faizli) */
  paidUpdated: number;
  /** Sigortadan istenebilecek */
  claimableFromInsurer: number;
  /** Limit dışında kalan geçici iş göremezlik (temporaryInLimit=false iken) */
  temporaryOutsideLimit: number;
}

/** Varsayılan: kaza tarihi 04.12.2021 ve sonrası ise geçici iş göremezlik limitin içinde. */
export function defaultTemporaryInLimit(eventDate: string | undefined | null): boolean {
  return !!eventDate && eventDate >= ZMTS_TEMPORARY_IN_LIMIT_FROM;
}

const LIMIT_TYPES = new Set(["TRAFFIC_INJURY", "WORK_INJURY"]);

/**
 * ZMTS kişi başı limit kontrolü (yaralama): davalılar arasında ZMTS sigortacısı varsa ve limit
 * bulunabiliyorsa, kusur ve mahsuplar sonrası iş göremezlik zararı limitle karşılaştırılır.
 */
export function calculateZmtsLimitCheck(
  draft: TrafficInjuryDraft,
  amounts: { temporaryAfterDeductions: number; permanentAfterPSD: number; zmtsPaidUpdated: number }
): ZmtsLimitCheck | undefined {
  if (!LIMIT_TYPES.has(draft.calculationType ?? "TRAFFIC_INJURY")) return undefined;
  const hasInsurer = (draft.parties?.defendants ?? []).some((d) => d.type === "COMPULSORY_TRAFFIC_INSURER");
  if (!hasInsurer) return undefined;

  const paymentLimit = (draft.zmtsPayments ?? []).map((p) => p.liabilityLimit ?? 0).find((v) => v > 0);
  let limit: number | null = null;
  let limitSource: ZmtsLimitCheck["limitSource"] = "ACCIDENT";
  if (paymentLimit) {
    limit = paymentLimit;
    limitSource = "PAYMENT";
  } else {
    limitSource = draft.zmtsLimitBasis === "CALCULATION" ? "CALCULATION" : "ACCIDENT";
    limit = zmtsPersonLimitAt(limitSource === "CALCULATION" ? draft.common.calculationDate : draft.common.eventDate);
    // Yabancı para birimiyle hesap: TL limit kurla çevrilir (ödeme kaydındaki limit hesap başında çevrilmiştir).
    const fx = resolveForeignCurrency(draft);
    if (limit != null && fx?.rate) limit = convertTlAmount(limit, fx.rate);
  }
  if (!limit || limit <= 0) return undefined;

  const auto = typeof draft.zmtsTemporaryInLimit !== "boolean";
  const temporaryInLimit = auto ? defaultTemporaryInLimit(draft.common.eventDate) : draft.zmtsTemporaryInLimit === true;
  const temporaryIncluded = temporaryInLimit ? roundMoney(amounts.temporaryAfterDeductions) : 0;
  const permanentIncluded = roundMoney(amounts.permanentAfterPSD);
  const comparedLoss = roundMoney(temporaryIncluded + permanentIncluded);
  const insurerPart = roundMoney(Math.min(limit, comparedLoss));
  const exceedingPart = roundMoney(Math.max(0, comparedLoss - limit));
  const paidUpdated = roundMoney(amounts.zmtsPaidUpdated);
  return {
    limit,
    limitSource,
    temporaryInLimit,
    temporaryInLimitAuto: auto,
    temporaryIncluded,
    permanentIncluded,
    comparedLoss,
    insurerPart,
    exceedingPart,
    paidUpdated,
    claimableFromInsurer: roundMoney(Math.max(0, insurerPart - paidUpdated)),
    temporaryOutsideLimit: temporaryInLimit ? 0 : roundMoney(amounts.temporaryAfterDeductions),
  };
}
