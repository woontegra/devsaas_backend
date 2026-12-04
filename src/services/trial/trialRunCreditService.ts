/**
 * Demo kredi — parasal sonuç (/calculations/run) başarılı olunca tüketim.
 * Idempotency: userId + calculationType + calculationId + inputFingerprint
 * (TrialCreditConsumption UNIQUE).
 */

import type { CalculationDraft } from "../../calculations/types.js";
import {
  applyTrialCreditForFingerprint,
  getTrialEntitlement,
  hasTrialCreditConsumption,
  TrialEntitlementError,
  type TrialEntitlementView,
} from "./trialEntitlementService.js";
import { hashTrialCreditInput } from "./trialCreditFingerprint.js";

const CALC_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

export function isValidClientCalculationId(id: string | null | undefined): id is string {
  return typeof id === "string" && CALC_ID_RE.test(id);
}

export type TrialRunPrepareResult = {
  isTrial: boolean;
  calculationId: string;
  inputFingerprint: string;
  alreadyConsumed: boolean;
  mustConsumeOnSuccess: boolean;
};

/**
 * Trial run öncesi:
 * - Aynı fingerprint daha önce tüketildiyse kredi aramadan izin ver.
 * - Yeni fingerprint için süre/kredi kontrolü yap; tüketim motor başarısından sonra.
 */
/** Demo kullanıcılar süre içinde sınırsız hesap yapar (kredi kullanılmaz). Krediye dönmek için false yapın. */
const DEMO_UNLIMITED = true;

export async function prepareTrialCreditForRun(params: {
  userId: string;
  calculationId: string;
  calculationType: string;
  draft: CalculationDraft;
}): Promise<TrialRunPrepareResult> {
  const ent = await getTrialEntitlement(params.userId);
  if (!ent.isTrial) {
    return {
      isTrial: false,
      calculationId: params.calculationId,
      inputFingerprint: "",
      alreadyConsumed: false,
      mustConsumeOnSuccess: false,
    };
  }

  // Demo: süre içinde sınırsız hesap — kredi düşülmez.
  if (ent.blockReason === "TRIAL_EXPIRED") {
    throw new TrialEntitlementError("Deneme süreniz sona erdi.", 403, "TRIAL_EXPIRED");
  }
  if (DEMO_UNLIMITED) {
    return {
      isTrial: true,
      calculationId: params.calculationId,
      inputFingerprint: "",
      alreadyConsumed: false,
      mustConsumeOnSuccess: false,
    };
  }

  if (!isValidClientCalculationId(params.calculationId)) {
    throw new TrialEntitlementError("Geçersiz hesaplama kimliği.", 400, "INVALID_CALCULATION_ID");
  }

  const inputFingerprint = hashTrialCreditInput(params.draft);

  const already = await hasTrialCreditConsumption({
    userId: params.userId,
    calculationType: params.calculationType,
    calculationId: params.calculationId,
    inputFingerprint,
  });

  if (already) {
    return {
      isTrial: true,
      calculationId: params.calculationId,
      inputFingerprint,
      alreadyConsumed: true,
      mustConsumeOnSuccess: false,
    };
  }

  if (ent.blockReason === "TRIAL_CREDITS_EXHAUSTED" || ent.creditsRemaining <= 0) {
    throw new TrialEntitlementError(
      "Demo hesaplama krediniz tükendi.",
      403,
      "TRIAL_CREDITS_EXHAUSTED"
    );
  }

  return {
    isTrial: true,
    calculationId: params.calculationId,
    inputFingerprint,
    alreadyConsumed: false,
    mustConsumeOnSuccess: true,
  };
}

/** Başarılı motor sonucundan sonra kredi düş (fingerprint idempotent). */
export async function finalizeTrialCreditAfterSuccessfulRun(params: {
  userId: string;
  calculationId: string;
  calculationType: string;
  inputFingerprint: string;
  mustConsumeOnSuccess: boolean;
}): Promise<{ trial: TrialEntitlementView | null; consumed: boolean }> {
  if (!params.mustConsumeOnSuccess || !params.inputFingerprint) {
    const trial = await getTrialEntitlement(params.userId).catch(() => null);
    return { trial: trial?.isTrial ? trial : null, consumed: false };
  }

  const result = await applyTrialCreditForFingerprint({
    userId: params.userId,
    calculationId: params.calculationId,
    calculationType: params.calculationType,
    inputFingerprint: params.inputFingerprint,
  });

  const trial = await getTrialEntitlement(params.userId);
  return { trial, consumed: result.consumed };
}

export function trialErrorHttpPayload(err: TrialEntitlementError) {
  return {
    error: err.message,
    code: err.code,
    message: err.message,
  };
}
