import type {
  InsuranceGarameEntry,
  InsurancePaymentRecord,
  TrafficInjuryDraft,
} from "../types.js";
import { manualLifeYears } from "../types.js";
import { roundMoney } from "../trafficInjury/money.js";
import { CALCULATION_HASH_VERSION } from "./calculationHashVersion.js";
import { activeCaregiverRow } from "../trafficInjury/calculateCaregiver.js";

function normalizeDate(iso: string | null | undefined): string | null {
  if (!iso?.trim()) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : iso.trim();
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t ? t : null;
}

function normalizeMoney(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return roundMoney(value);
}

function normalizeMoneyOrNull(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return roundMoney(value);
}

function normalizeRate(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return roundMoney(value);
}

function normalizeGarameEntries(entries: InsuranceGarameEntry[] | undefined): Array<{
  subjectRef: string | null;
  externalPersonLabel: string | null;
}> {
  return (entries ?? []).map((e) => ({
    subjectRef: e.subjectRef ?? null,
    externalPersonLabel: normalizeOptionalString(e.externalPersonLabel),
  }));
}

function normalizeInsurancePayments(payments: InsurancePaymentRecord[]): Array<{
  paymentDate: string | null;
  paymentAmount: number;
  liabilityLimit: number;
  accidentLimit: number | null;
  garameEnabled: boolean;
  garameEntries: Array<{ subjectRef: string | null; externalPersonLabel: string | null }>;
}> {
  return payments.map((p) => ({
    paymentDate: normalizeDate(p.paymentDate),
    paymentAmount: normalizeMoney(p.paymentAmount),
    liabilityLimit: normalizeMoney(p.liabilityLimit),
    accidentLimit: normalizeMoneyOrNull(p.accidentLimit),
    garameEnabled: p.garameEnabled === true,
    garameEntries: p.garameEnabled === true ? normalizeGarameEntries(p.garameEntries) : [],
  }));
}

/** TRAFFIC_INJURY motor girdisi — hash ve erişim için canonical form */
export function normalizeTrafficInjuryInput(draft: TrafficInjuryDraft): Record<string, unknown> {
  // Bakıcı gideri hesaba girer; yalnızca doluysa eklenir (eski kayıtların özeti değişmesin diye).
  const cg = activeCaregiverRow(draft);
  const caregiver = cg
    ? {
        caregiver: {
          startDate: normalizeDate(cg.startDate),
          endDate: normalizeDate(cg.endDate),
          durationType: cg.durationType ?? null,
          durationValue: cg.durationValue ?? null,
          wageMode: cg.wageMode ?? null,
          amount: normalizeMoney(cg.amount),
          wageOverrides: (cg.wageOverrides ?? [])
            .filter((o) => o && o.amount > 0)
            .map((o) => ({ periodStart: normalizeDate(o.periodStart), amount: normalizeMoney(o.amount) }))
            .sort((a, b) => String(a.periodStart).localeCompare(String(b.periodStart))),
        },
      }
    : {};
  return {
    ...caregiver,
    calculationType: draft.calculationType,
    calculationHashVersion: CALCULATION_HASH_VERSION,
    common: {
      eventDate: normalizeDate(draft.common.eventDate),
      calculationDate: normalizeDate(draft.common.calculationDate),
      ...(draft.common?.extendProcessedToYearEnd === true ? { extendProcessedToYearEnd: true } : {}),
    },
    processedPeriodStartDate: normalizeDate(draft.processedPeriodStartDate),
    processedPeriodEndDate: normalizeDate(draft.processedPeriodEndDate),
    plaintiff: {
      birthDate: normalizeDate(draft.parties.plaintiff.birthDate),
      gender: draft.parties.plaintiff.gender || null,
      ...(draft.parties.plaintiff.diedAfterAccident === true && draft.parties.plaintiff.deathDate
        ? { deathDate: normalizeDate(draft.parties.plaintiff.deathDate) }
        : {}),
    },
    passivePhaseAge: draft.passivePhaseAge ?? null,
    ...(manualLifeYears(draft.manualLifeExpectancy) != null ? { manualLifeYears: manualLifeYears(draft.manualLifeExpectancy) } : {}),
    ...(draft.foreignCurrency?.code ? { foreignCurrency: { code: draft.foreignCurrency.code, rateDate: draft.foreignCurrency.rateDate ?? null, rate: draft.foreignCurrency.rate ?? null, passiveMonthly: draft.foreignCurrency.passiveMonthly ?? null } } : {}),
    // Askerlik yalnız seçildiyse eklenir; eski kayıtların özeti değişmez.
    ...(draft.military?.status === "NOT_COMPLETED"
      ? { military: { status: "NOT_COMPLETED", durationMonths: draft.military.durationMonths === 6 ? 6 : 12, gapYears: draft.military.gapYears === 2 ? 2 : 1 } }
      : draft.military?.status === "COMPLETED"
        ? { military: { status: "COMPLETED" } }
        : {}),
    disability: {
      permanentDisabilityRate: normalizeRate(draft.disability.permanentDisabilityRate),
      disabilityStartDate: normalizeDate(draft.disability.disabilityStartDate),
      ...(draft.disability.startAt18 === true ? { startAt18: true } : {}),
    },
    temporaryIncapacityPeriods: draft.temporaryIncapacityPeriods.map((p) => ({
      startDate: normalizeDate(p.startDate),
      endDate: normalizeDate(p.endDate),
    })),
    temporaryIncapacityIgnoreGaps: draft.temporaryIncapacityIgnoreGaps === true,
    ...(draft.temporaryIncapacitySkipUnder18 === true ? { temporaryIncapacitySkipUnder18: true } : {}),
    ...(draft.temporaryIncapacitySkipUnder18 === true && draft.temporaryIncapacityUnder18Blank === true ? { temporaryIncapacityUnder18Blank: true } : {}),
    liability: {
      injuredFaultRatio: normalizeRate(draft.liability.injuredFaultRatio),
      externalFaultRatio: normalizeRate(draft.liability.externalFaultRatio),
    },
    accidentIncome: {
      incomeMode: draft.accidentIncome.incomeMode,
      ...(draft.accidentIncome.agiFamily?.maritalStatus === "NO_AGI" ? { agiNone: true } : {}),
      ...(typeof draft.zmtsTemporaryInLimit === "boolean" ? { zmtsTemporaryInLimit: draft.zmtsTemporaryInLimit } : {}),
      fixedAmount: normalizeMoneyOrNull(draft.accidentIncome.fixedAmount),
      averageNetResult: normalizeMoneyOrNull(draft.accidentIncome.averageNetResult),
      ...(draft.accidentIncome.incomeMode === "coefficient"
        ? {
            coefficientKnownWage: normalizeMoneyOrNull(draft.accidentIncome.coefficientKnownWage),
            coefficientMinWage: normalizeMoneyOrNull(draft.accidentIncome.coefficientMinWage),
            ...(draft.accidentIncome.coefficientBasis === "GROSS" ? { coefficientBasis: "GROSS" } : {}),
          }
        : {}),
      ...(draft.accidentIncome.incomeMode === "periods"
        ? {
            wagePeriods: (draft.accidentIncome.wagePeriods ?? []).map((r) => ({
              startDate: r.startDate,
              endDate: r.endDate,
              amount: normalizeMoney(r.amount),
              amountKind: r.amountKind === "gross" ? "gross" : "net",
            })),
          }
        : {}),
    },
    // Hastane / yol masrafları hesaba girer; yalnızca tutar varsa eklenir.
    ...([...(draft.hospitalExpenses ?? []), ...(draft.travelExpenses ?? [])].some((e) => (e.amount ?? 0) > 0)
      ? {
          hospitalExpenses: (draft.hospitalExpenses ?? []).map((e) => normalizeMoney(e.amount)),
          travelExpenses: (draft.travelExpenses ?? []).map((e) => normalizeMoney(e.amount)),
        }
      : {}),
    // Sosyal yardım ödeneği hesaba girer; yalnızca tutar varsa eklenir (eski kayıtların özeti değişmesin).
    ...((draft.sosyalYardimOdenekleri ?? []).some((d) => (d.amount ?? 0) > 0)
      ? {
          sosyalYardimOdenekleri: (draft.sosyalYardimOdenekleri ?? []).map((d) => ({
            amount: normalizeMoneyOrNull(d.amount),
          })),
        }
      : {}),
    capitalValueDocuments: draft.capitalValueDocuments.map((d) => ({
      amount: normalizeMoneyOrNull(d.amount),
    })),
    zmtsPayments: normalizeInsurancePayments(draft.zmtsPayments ?? []),
    cascoPayments: normalizeInsurancePayments(draft.cascoPayments ?? []),
    ...((draft.workInsurerPayments ?? []).length > 0
      ? { workInsurerPayments: normalizeInsurancePayments(draft.workInsurerPayments ?? []) }
      : {}),
  };
}
