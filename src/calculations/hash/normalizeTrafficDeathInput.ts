import { manualLifeYears, type TrafficDeathDraft } from "../types.js";
import { resolveBeneficiaryClaimantStatus } from "../beneficiaryClaimantStatus.js";
import { coerceUnder18ChildCount } from "../trafficDeath/marriageProbability.js";
import { CALCULATION_HASH_VERSION } from "./calculationHashVersion.js";

function normalizeDate(iso: string | null | undefined): string | null {
  if (!iso?.trim()) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : iso.trim();
}

function normalizeMoneyOrNull(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function normalizeMoney(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/** Garame ayarı: yalnızca hesaba etki eden alanlar. */
function normalizeGarameSettings(s: TrafficDeathDraft["zmtsGarame"]) {
  return {
    insurerInCase: s?.insurerInCase !== false,
    forceGarame: s?.forceGarame === true,
    personLimit: normalizeMoney(s?.personLimit),
  };
}

function normalizePayments(payments: TrafficDeathDraft["zmtsPayments"], withClaimant = false) {
  return (payments ?? []).map((p) => ({
    paymentDate: normalizeDate(p.paymentDate),
    paymentAmount: normalizeMoney(p.paymentAmount),
    liabilityLimit: normalizeMoney(p.liabilityLimit),
    accidentLimit: normalizeMoneyOrNull(p.accidentLimit),
    garameEnabled: p.garameEnabled === true,
    ...(withClaimant
      ? {
          claimantId: p.claimantId?.trim() || null,
          claimantName: p.claimantName?.trim() || null,
          claimantRelation: p.claimantRelation?.trim() || null,
        }
      : {}),
    deathGarameRows: (p.deathGarameRows ?? []).map((person) => ({
      claimantId: person.claimantId?.trim() || null,
      claimantStatus: person.claimantStatus ?? null,
      claimantRelation: person.claimantRelation?.trim() || null,
      paymentDate: normalizeDate(person.paymentDate),
      paymentAmount: normalizeMoney(person.paymentAmount),
      liabilityLimit: normalizeMoney(person.liabilityLimit),
      accidentLimit: normalizeMoney(person.accidentLimit),
    })),
  }));
}

export function normalizeTrafficDeathInput(draft: TrafficDeathDraft): Record<string, unknown> {
  const income = draft.accidentIncome;
  return {
    calculationHashVersion: CALCULATION_HASH_VERSION,
    calculationType: draft.calculationType,
    // Pay hesabı yöntemi yalnız yüzde esası seçildiyse eklenir.
    ...(draft.shareMethod === "PERCENT" ? { shareMethod: "PERCENT" } : {}),
    // Kusurlu hak sahibi yalnız seçildiyse eklenir (eski kayıtların özeti değişmez).
    ...(draft.claimantOwnFault && Number(draft.claimantOwnFault.rate) > 0
      ? {
          claimantOwnFault: {
            claimantId: draft.claimantOwnFault.claimantId,
            rate: Number(draft.claimantOwnFault.rate),
            applyToAll: draft.claimantOwnFault.applyToAll === true,
          },
        }
      : {}),
    employmentStatus: draft.employmentStatus ?? null,
    common: {
      eventDate: normalizeDate(draft.common?.eventDate),
      calculationDate: normalizeDate(draft.common?.calculationDate),
      ...(draft.common?.extendProcessedToYearEnd === true ? { extendProcessedToYearEnd: true } : {}),
    },
    deceased: {
      fullName: draft.deceased?.fullName?.trim() || null,
      birthDate: normalizeDate(draft.deceased?.birthDate),
      deathDate: normalizeDate(draft.deceased?.deathDate),
      gender: draft.deceased?.gender ?? null,
      ...(manualLifeYears(draft.deceased?.manualLifeExpectancy) != null ? { manualLifeYears: manualLifeYears(draft.deceased?.manualLifeExpectancy) } : {}),
    },
    accidentIncome: {
      incomeMode: income?.incomeMode ?? "minWage",
      ...(income?.agiFamily?.maritalStatus === "NO_AGI" ? { agiNone: true } : {}),
      fixedAmount: normalizeMoneyOrNull(income?.fixedAmount),
      averageNetResult: normalizeMoneyOrNull(income?.averageNetResult),
      ...(income?.incomeMode === "coefficient"
        ? {
            coefficientKnownWage: normalizeMoneyOrNull(income.coefficientKnownWage),
            coefficientMinWage: normalizeMoneyOrNull(income.coefficientMinWage),
            ...(income.coefficientBasis === "GROSS" ? { coefficientBasis: "GROSS" } : {}),
          }
        : {}),
      ...(income?.incomeMode === "periods"
        ? {
            wagePeriods: (income.wagePeriods ?? []).map((r) => ({
              startDate: r.startDate,
              endDate: r.endDate,
              amount: normalizeMoney(r.amount),
              amountKind: r.amountKind === "gross" ? "gross" : "net",
            })),
          }
        : {}),
    },
    nonWorkingSelectedIncome: normalizeMoneyOrNull(draft.nonWorkingSelectedIncome),
    ...(draft.foreignCurrency?.code ? { foreignCurrency: { code: draft.foreignCurrency.code, rateDate: draft.foreignCurrency.rateDate ?? null, rate: draft.foreignCurrency.rate ?? null, passiveMonthly: draft.foreignCurrency.passiveMonthly ?? null } } : {}),
    beneficiaries: (draft.beneficiaries ?? []).map((b) => ({
      id: b.id,
      fullName: b.fullName?.trim() || null,
      relation: b.relation ?? null,
      birthDate: normalizeDate(b.birthDate),
      gender: b.gender ?? null,
      claimantStatus: resolveBeneficiaryClaimantStatus(b),
      ...(b.relation === "child" && b.childEducationLevel ? { childEducationLevel: b.childEducationLevel } : {}),
      ...(b.relation === "child" && b.supportEndAge != null ? { supportEndAge: b.supportEndAge } : {}),
      ...(b.relation === "child" && b.marriedAfterEvent === true && b.marriageDate ? { marriageDate: normalizeDate(b.marriageDate) } : {}),
      ...(manualLifeYears(b.manualLifeExpectancy) != null ? { manualLifeYears: manualLifeYears(b.manualLifeExpectancy) } : {}),
    })),
    marriageProbabilityDeduction: {
      under18ChildCount: coerceUnder18ChildCount(draft.marriageProbabilityDeduction?.under18ChildCount),
    },
    ...(draft.educationExpenseDeduction?.includeMother === true ? { educationIncludeMother: true } : {}),
    ...(draft.educationExpenseDeduction?.supportStartAt18 === true ? { supportStartAt18: true } : {}),
    ...(draft.educationExpenseDeduction?.skipRearingDeduction === true ? { skipRearingDeduction: true } : {}),
    ...(draft.educationExpenseDeduction?.rearingEndAt18 === true ? { rearingEndAt18: true } : {}),
    ...(draft.deceasedFamilyInfo?.probableExtraChild === true ? { probableExtraChild: true } : {}),
    ...(typeof draft.passivePhaseAge === "number" ? { passivePhaseAge: draft.passivePhaseAge } : {}),
    ...(draft.deceasedFamilyInfo?.probableSpouseAfterExit === true ? { probableSpouseAfterExit: true } : {}),
    ...(draft.deceasedFamilyInfo?.widowProbableChildCount === 1 ? { widowProbableChildCount: 1 } : {}),
    ...(draft.deceasedFamilyInfo?.widowRemarriage === true ? { widowRemarriage: true } : {}),
    ...(draft.deceasedFamilyInfo?.probableFamilyDisabled === true ? { probableFamilyDisabled: true } : {}),
    ...(typeof draft.deceasedFamilyInfo?.probableMarriageAge === "number" ? { probableMarriageAge: draft.deceasedFamilyInfo.probableMarriageAge } : {}),
    ...(draft.deceasedFamilyInfo?.probableSpouseAfterExitChildCount ? { probableSpouseAfterExitChildCount: draft.deceasedFamilyInfo.probableSpouseAfterExitChildCount } : {}),
    capitalValueDocuments: (draft.capitalValueDocuments ?? []).map((d) => ({
      amount: normalizeMoneyOrNull(d.amount),
      ...(d.beneficiaryId?.trim() ? { beneficiaryId: d.beneficiaryId.trim() } : {}),
    })),
    zmtsPayments: normalizePayments(draft.zmtsPayments, true),
    cascoPayments: normalizePayments(draft.cascoPayments, true),
    zmtsGarame: normalizeGarameSettings(draft.zmtsGarame),
    cascoGarame: normalizeGarameSettings(draft.cascoGarame),
    ...((draft.workInsurerPayments ?? []).length > 0 || draft.workGarame
      ? {
          workInsurerPayments: normalizePayments(draft.workInsurerPayments, true),
          workGarame: normalizeGarameSettings(draft.workGarame),
        }
      : {}),
  };
}
