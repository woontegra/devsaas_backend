/**
 * WORK_* hash normalizer — motor matematiğine dokunmaz.
 * SavedCalculation lifecycle için canonical girdi özeti.
 */

import type { WorkDeathDraft, WorkInjuryDraft } from "../types.js";

function commonBlock(draft: WorkInjuryDraft | WorkDeathDraft) {
  return {
    eventDate: draft.common?.eventDate ?? "",
    calculationDate: draft.common?.calculationDate ?? "",
    internalFileName: draft.common?.internalFileName ?? "",
  };
}

export function normalizeWorkInjuryInput(draft: WorkInjuryDraft): Record<string, unknown> {
  return {
    calculationType: "WORK_INJURY",
    schemaVersion: draft.schemaVersion ?? null,
    common: commonBlock(draft),
    employee: draft.employee ?? null,
    employment: draft.employment ?? null,
    incomePeriods: draft.incomePeriods ?? [],
    liability: draft.liability ?? null,
    disability: draft.disability ?? null,
    temporaryIncapacityPeriods: draft.temporaryIncapacityPeriods ?? [],
    sgkIncome: draft.sgkIncome ?? [],
    capitalValueDocuments: draft.capitalValueDocuments ?? [],
    careAndExpenses: draft.careAndExpenses ?? null,
    priorPayments: draft.priorPayments ?? [],
  };
}

export function normalizeWorkDeathInput(draft: WorkDeathDraft): Record<string, unknown> {
  return {
    calculationType: "WORK_DEATH",
    schemaVersion: draft.schemaVersion ?? null,
    common: commonBlock(draft),
    deceasedEmployee: draft.deceasedEmployee ?? null,
    employment: draft.employment ?? null,
    incomePeriods: draft.incomePeriods ?? [],
    beneficiaries: draft.beneficiaries ?? [],
    supportRelations: draft.supportRelations ?? [],
    liability: draft.liability ?? null,
    sgkDeathIncomes: draft.sgkDeathIncomes ?? [],
    capitalValueDocuments: draft.capitalValueDocuments ?? [],
    expenses: draft.expenses ?? [],
    priorPayments: draft.priorPayments ?? [],
  };
}
