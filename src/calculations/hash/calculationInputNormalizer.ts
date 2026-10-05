import type { CalculationDraft } from "../types.js";
import { normalizeTrafficInjuryInput } from "./normalizeTrafficInjuryInput.js";
import { normalizeTrafficDeathInput } from "./normalizeTrafficDeathInput.js";
import { normalizeWorkInjuryInput, normalizeWorkDeathInput } from "./normalizeWorkInput.js";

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
      return normalizeTrafficInjuryInput(draft);
    case "TRAFFIC_DEATH":
      return normalizeTrafficDeathInput(draft);
    case "WORK_INJURY":
      return normalizeWorkInjuryInput(draft);
    case "WORK_DEATH":
      return normalizeWorkDeathInput(draft);
    default:
      throw new UnsupportedHashCalculationTypeError(
        (draft as { calculationType?: string }).calculationType ?? "unknown"
      );
  }
}
