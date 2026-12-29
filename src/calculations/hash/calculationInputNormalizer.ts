import type { CalculationDraft } from "../types.js";
import { normalizeTrafficInjuryInput } from "./normalizeTrafficInjuryInput.js";
import { normalizeTrafficDeathInput } from "./normalizeTrafficDeathInput.js";

export class UnsupportedHashCalculationTypeError extends Error {
  constructor(calculationType: string) {
    super(`Hash normalizer henüz tanımlı değil: ${calculationType}`);
    this.name = "UnsupportedHashCalculationTypeError";
  }
}

/** Hesap motorunu etkileyen alanların canonical temsili — tek kaynak backend */
export function normalizeCalculationInput(draft: CalculationDraft): Record<string, unknown> {
  switch (draft.calculationType) {
    case "TRAFFIC_INJURY":
    case "WORK_INJURY":
    case "SGK_RECOURSE_INJURY":
    case "GUARANTEE_FUND_INJURY":
    case "GUARANTEE_RECOURSE_INJURY":
    case "MALPRACTICE_INJURY":
      return normalizeTrafficInjuryInput(draft);
    case "TRAFFIC_DEATH":
    case "WORK_DEATH":
    case "SGK_RECOURSE_DEATH":
    case "GUARANTEE_FUND_DEATH":
    case "GUARANTEE_RECOURSE_DEATH":
    case "MALPRACTICE_DEATH":
      return normalizeTrafficDeathInput(draft);
    default:
      throw new UnsupportedHashCalculationTypeError(
        (draft as { calculationType?: string }).calculationType ?? "unknown"
      );
  }
}
