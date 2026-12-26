import type { AccidentIncomeBlock, IncomeMode, ValidationIssue } from "./types.js";
import { getNetMinWageForDate } from "../data/netMinWage.js";
import { isValidIsoDateOnly, pushError, pushWarning } from "./validationHelpers.js";
import { addDaysIso } from "./trafficInjury/dateUtils.js";

/** Katsayı = bilinen net ücret / net asgari ücret (4 hane). Geçersizse null. */
export function computeIncomeCoefficient(block: AccidentIncomeBlock | undefined): number | null {
  const known = block?.coefficientKnownWage;
  const minWage = block?.coefficientMinWage;
  if (typeof known !== "number" || !Number.isFinite(known) || known <= 0) return null;
  if (typeof minWage !== "number" || !Number.isFinite(minWage) || minWage <= 0) return null;
  return Math.round((known / minWage) * 10000) / 10000;
}

export function resolveIncomeMode(block: AccidentIncomeBlock | undefined): IncomeMode {
  if (!block) return "minWage";
  if (block.incomeMode === "minWage" ||
    block.incomeMode === "fixed" ||
    block.incomeMode === "average" ||
    block.incomeMode === "coefficient" ||
    block.incomeMode === "periods") {
    return block.incomeMode;
  }
  if (block.useAverage) return "average";
  if (typeof block.fixedAmount === "number" && block.fixedAmount > 0) return "fixed";
  return "minWage";
}

export function validateAccidentIncome(
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
  income: AccidentIncomeBlock | undefined,
  eventDate: string | undefined,
  fieldPrefix = "accidentIncome"
): void {
  const block = income ?? {
    incomeMode: "minWage" as const,
    fixedAmount: null,
    averageSources: [],
  };
  const mode = resolveIncomeMode(block);

  if (typeof block.fixedAmount === "number" && block.fixedAmount < 0) {
    pushError(errors, `${fieldPrefix}.fixedAmount`, "NEGATIVE_AMOUNT", "Sabit gelir negatif olamaz.");
  }

  const sources = Array.isArray(block.averageSources) ? block.averageSources : [];
  sources.forEach((s, i) => {
    const prefix = `${fieldPrefix}.averageSources[${i}]`;
    if (typeof s.amount !== "number" || Number.isNaN(s.amount)) {
      pushError(errors, `${prefix}.amount`, "INVALID_NUMBER", "Gelir tutarı sayı olmalıdır.");
    } else if (s.amount < 0) {
      pushError(errors, `${prefix}.amount`, "NEGATIVE_AMOUNT", "Gelir tutarı negatif olamaz.");
    }
    if (s.amountKind === "gross" && s.amount > 0) {
      if (typeof s.netAmount !== "number" || Number.isNaN(s.netAmount)) {
        pushError(
          errors,
          `${prefix}.netAmount`,
          "REQUIRED",
          "Brüt tutar için net karşılık hesaplanmalıdır."
        );
      } else if (s.netAmount < 0) {
        pushError(errors, `${prefix}.netAmount`, "NEGATIVE_AMOUNT", "Net karşılık negatif olamaz.");
      }
    }
  });

  if (mode === "periods") {
    const rows = Array.isArray(block.wagePeriods) ? block.wagePeriods : [];
    if (rows.length === 0) {
      pushWarning(warnings, `${fieldPrefix}.wagePeriods`, "INCOME_MISSING", "Dönem dönem ücret için en az bir dönem girilmelidir.");
      return;
    }
    rows.forEach((r, i) => {
      const prefix = `${fieldPrefix}.wagePeriods[${i}]`;
      if (!isValidIsoDateOnly(r.startDate) || !isValidIsoDateOnly(r.endDate)) {
        pushError(errors, prefix, "INVALID_DATE", `${i + 1}. dönemin başlangıç ve bitiş tarihi girilmelidir.`);
      } else if (r.startDate > r.endDate) {
        pushError(errors, prefix, "INVALID_RANGE", `${i + 1}. dönemin bitişi başlangıcından önce olamaz.`);
      }
      if (typeof r.amount !== "number" || Number.isNaN(r.amount) || r.amount <= 0) {
        pushError(errors, `${prefix}.amount`, "INVALID_NUMBER", `${i + 1}. dönemin tutarı girilmelidir.`);
      }
    });
    const sorted = rows
      .filter((r) => isValidIsoDateOnly(r.startDate) && isValidIsoDateOnly(r.endDate) && r.startDate <= r.endDate)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (cur.startDate <= prev.endDate) {
        pushError(errors, `${fieldPrefix}.wagePeriods`, "OVERLAP", `Dönemler çakışıyor: ${prev.startDate} – ${prev.endDate} ile ${cur.startDate} – ${cur.endDate}.`);
      } else if (addDaysIso(prev.endDate, 1) < cur.startDate) {
        pushWarning(
          warnings,
          `${fieldPrefix}.wagePeriods`,
          "GAP",
          `${prev.endDate} ile ${cur.startDate} arasında ücret girilmemiş; bu aralıkta önceki dönemin asgari ücrete oranı (katsayı) kullanılır.`
        );
      }
    }
    if (sorted[0] && isValidIsoDateOnly(eventDate) && sorted[0].startDate > eventDate) {
      pushWarning(
        warnings,
        `${fieldPrefix}.wagePeriods`,
        "GAP",
        `Kaza tarihi ile ilk dönem (${sorted[0].startDate}) arasında ücret girilmemiş; bu aralıkta ilk dönemin asgari ücrete oranı (katsayı) kullanılır.`
      );
    }
    return;
  }

  if (mode === "coefficient") {
    const fields: Array<["coefficientKnownWage" | "coefficientMinWage", string]> = [
      ["coefficientKnownWage", "Bilinen ücret"],
      ["coefficientMinWage", "Asgari ücret"],
    ];
    for (const [key, label] of fields) {
      const v = block[key];
      if (typeof v === "number" && v < 0) {
        pushError(errors, `${fieldPrefix}.${key}`, "NEGATIVE_AMOUNT", `${label} negatif olamaz.`);
      } else if (typeof v !== "number" || Number.isNaN(v) || v <= 0) {
        pushWarning(warnings, `${fieldPrefix}.${key}`, "INCOME_MISSING", `Katsayı için ${label.toLowerCase()} girilmelidir.`);
      }
    }
    if (!isValidIsoDateOnly(eventDate)) {
      pushWarning(warnings, fieldPrefix, "INCOME_EVENT_DATE_MISSING", "Katsayı modu için geçerli kaza tarihi gereklidir.");
    } else if (getNetMinWageForDate(eventDate) == null) {
      pushWarning(
        warnings,
        fieldPrefix,
        "MIN_WAGE_PERIOD_MISSING",
        `${eventDate} tarihi için tanımlı net asgari ücret dönemi bulunamadı.`
      );
    }
    return;
  }

  if (mode === "minWage") {
    if (!isValidIsoDateOnly(eventDate)) {
      pushWarning(
        warnings,
        fieldPrefix,
        "INCOME_EVENT_DATE_MISSING",
        "Asgari ücret modu için geçerli kaza tarihi gereklidir."
      );
    } else if (getNetMinWageForDate(eventDate) == null) {
      pushWarning(
        warnings,
        fieldPrefix,
        "MIN_WAGE_PERIOD_MISSING",
        `${eventDate} tarihi için tanımlı net asgari ücret dönemi bulunamadı.`
      );
    }
    return;
  }

  if (mode === "fixed") {
    if (typeof block.fixedAmount !== "number" || Number.isNaN(block.fixedAmount) || block.fixedAmount <= 0) {
      pushWarning(warnings, `${fieldPrefix}.fixedAmount`, "INCOME_MISSING", "Sabit gelir tutarı girilmelidir.");
    }
    return;
  }

  if (mode === "average") {
    if (
      typeof block.averageNetResult !== "number" ||
      Number.isNaN(block.averageNetResult) ||
      block.averageNetResult <= 0
    ) {
      pushWarning(
        warnings,
        `${fieldPrefix}.averageNetResult`,
        "INCOME_MISSING",
        "Ortalama gelir modunda hesaplanmış ortalama net gelir girilmelidir."
      );
    }
    if (sources.length === 0) {
      pushWarning(
        warnings,
        `${fieldPrefix}.averageSources`,
        "AVERAGE_INCOME_EMPTY",
        "Ortalama gelir seçildi ancak kaynak eklenmedi."
      );
    }
  }
}
