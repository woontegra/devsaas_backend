import { CALCULATION_SCHEMA_VERSION, type CalculationValidateResponse } from "./types.js";
import { isObject } from "./validationHelpers.js";
import { resolveForeignCurrency } from "./foreignCurrency.js";
import { validateTrafficInjuryDraft } from "./validateTrafficInjury.js";
import { validateTrafficDeathDraft } from "./validateTrafficDeath.js";

/**
 * Tür bazlı doğrulama dispatcher — aktüeryal hesap / mortalite / parasal sonuç yok.
 */
/** Yabancı para birimiyle hesap seçildiyse: gelir "Sabit ücret" olmalı, aktif ve pasif tutar girilmeli. */
function withForeignCurrencyChecks(input: unknown, out: CalculationValidateResponse): CalculationValidateResponse {
  if (!isObject(input)) return out;
  const fc = (input as { foreignCurrency?: { code?: string; passiveMonthly?: number } }).foreignCurrency;
  if (!fc || (fc.code !== "EUR" && fc.code !== "USD" && fc.code !== "GBP")) return out;
  const inc = (input as { accidentIncome?: { incomeMode?: string; fixedAmount?: number | null } }).accidentIncome;
  const errors = [...out.errors];
  if (inc?.incomeMode === "periods") {
    // Dönemlerin tarih/çakışma kontrolü programın kendi dönem kontrolündedir; burada en az bir tutar aranır.
    const rows = (inc as { wagePeriods?: Array<{ amount?: number }> }).wagePeriods ?? [];
    if (!rows.some((r) => typeof r?.amount === "number" && r.amount > 0)) {
      errors.push({ field: "accidentIncome.wagePeriods", code: "FOREIGN_INCOME_AMOUNT", message: "Yabancı para birimiyle en az bir dönemin aylık net tutarını girin." });
    }
  } else if (inc?.incomeMode !== "fixed") {
    errors.push({ field: "accidentIncome.incomeMode", code: "FOREIGN_INCOME_MODE", message: "Yabancı para birimiyle hesapta gelir türü \"Sabit ücret\" ya da \"Dönem dönem ücret\" olmalıdır." });
  } else if (!(typeof inc.fixedAmount === "number" && inc.fixedAmount > 0)) {
    errors.push({ field: "accidentIncome.fixedAmount", code: "FOREIGN_INCOME_AMOUNT", message: "Yabancı para birimiyle aylık net geliri girin." });
  }
  const fx = resolveForeignCurrency(input as Parameters<typeof resolveForeignCurrency>[0]);
  if (fx && !fx.rate) {
    errors.push({ field: "foreignCurrency.rate", code: "FOREIGN_RATE", message: "Seçilen tarih için kur bulunamadı; kuru elle girin." });
  }
  if (!(typeof fc.passiveMonthly === "number" && fc.passiveMonthly > 0)) {
    errors.push({ field: "foreignCurrency.passiveMonthly", code: "FOREIGN_PASSIVE", message: "Yabancı para birimiyle pasif dönem aylık gelirini girin." });
  }
  if (errors.length === out.errors.length) return out;
  return { ...out, valid: false, errors, message: "Veri doğrulaması başarısız." };
}

export function validateCalculationDraft(input: unknown): CalculationValidateResponse {
  return withForeignCurrencyChecks(input, validateCalculationDraftInner(input));
}

function validateCalculationDraftInner(input: unknown): CalculationValidateResponse {
  if (!isObject(input)) {
    return {
      valid: false,
      schemaVersion: CALCULATION_SCHEMA_VERSION,
      errors: [{ field: "", code: "INVALID_BODY", message: "İstek gövdesi bir nesne olmalıdır." }],
      warnings: [],
      completedSections: [],
      missingSections: [],
      message: "Veri doğrulaması başarısız.",
    };
  }

  switch (input.calculationType) {
    case "TRAFFIC_INJURY":
      return validateTrafficInjuryDraft(input);
    case "TRAFFIC_DEATH":
      return validateTrafficDeathDraft(input);
    // İş kazası sayfaları trafik sayfalarıyla aynı yapıdadır.
    case "WORK_INJURY":
    case "SGK_RECOURSE_INJURY":
    case "GUARANTEE_FUND_INJURY":
    case "GUARANTEE_RECOURSE_INJURY":
    case "MALPRACTICE_INJURY":
      return validateTrafficInjuryDraft(input);
    case "WORK_DEATH":
    case "SGK_RECOURSE_DEATH":
    case "GUARANTEE_FUND_DEATH":
    case "GUARANTEE_RECOURSE_DEATH":
    case "MALPRACTICE_DEATH":
      return validateTrafficDeathDraft(input);
    default:
      return {
        valid: false,
        schemaVersion: CALCULATION_SCHEMA_VERSION,
        errors: [{ field: "calculationType", code: "INVALID_TYPE", message: "Geçersiz hesap türü." }],
        warnings: [],
        completedSections: [],
        missingSections: [],
        message: "Geçersiz hesap türü.",
      };
  }
}
