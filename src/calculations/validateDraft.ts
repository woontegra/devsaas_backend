import { CALCULATION_SCHEMA_VERSION, type CalculationValidateResponse } from "./types.js";
import { isObject } from "./validationHelpers.js";
import { validateTrafficInjuryDraft } from "./validateTrafficInjury.js";
import { validateTrafficDeathDraft } from "./validateTrafficDeath.js";

/**
 * Tür bazlı doğrulama dispatcher — aktüeryal hesap / mortalite / parasal sonuç yok.
 */
export function validateCalculationDraft(input: unknown): CalculationValidateResponse {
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
      return validateTrafficInjuryDraft(input);
    case "WORK_DEATH":
    case "SGK_RECOURSE_DEATH":
    case "GUARANTEE_FUND_DEATH":
    case "GUARANTEE_RECOURSE_DEATH":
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
