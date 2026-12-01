import type { TrafficInjuryDraft } from "../types.js";
import { applyCapitalValueDeduction } from "./applyCapitalValueDeduction.js";
import { applyFault } from "./applyFault.js";
import { buildFuturePeriods } from "./buildFuturePeriods.js";
import { buildProcessedWindow } from "./buildProcessedPeriods.js";
import { calculateFuturePermanent } from "./calculateFuturePermanent.js";
import { calculateProcessedPermanent } from "./calculateProcessedPermanent.js";
import { calculateTemporaryIncapacity, resolveTemporaryIncapacityGapIgnored } from "./calculateTemporaryIncapacity.js";
import { computeEffectiveTemporaryRange } from "../tempIncapacityPeriodUtils.js";
import { resolveIncome } from "./resolveIncome.js";
import { resolveLifeExpectancy } from "./resolveLifeExpectancy.js";
import { calculateInsuranceDeductions } from "./calculateInsuranceDeductions.js";
import { calculateCaregiver } from "./calculateCaregiver.js";
import { roundMoney } from "./money.js";
import type { TrafficInjuryCalculationResult } from "./types.js";
import { assertDisabilityStartDateForCalculation } from "../disabilityStartDateValidation.js";

function sumPsd(documents: TrafficInjuryDraft["capitalValueDocuments"]): number {
  return roundMoney(
    documents.reduce((s, d) => s + (typeof d.amount === "number" && d.amount > 0 ? d.amount : 0), 0)
  );
}

export function calculateTrafficInjury(draft: TrafficInjuryDraft): TrafficInjuryCalculationResult {
  assertDisabilityStartDateForCalculation(draft);
  const warnings: string[] = [];

  const income = resolveIncome(draft, warnings);
  const life = resolveLifeExpectancy(draft);
  const processedWindow = buildProcessedWindow(draft);

  const temp = calculateTemporaryIncapacity(draft, processedWindow, income);
  const processed = calculateProcessedPermanent(draft, processedWindow, income);

  const gapIgnored = resolveTemporaryIncapacityGapIgnored(draft);
  const temporaryIncapacityEffectiveRange = gapIgnored
    ? computeEffectiveTemporaryRange(draft.temporaryIncapacityPeriods)
    : null;

  const futureSegments = buildFuturePeriods(
    draft.common.calculationDate,
    life.probableLifeEndDate,
    life.passivePhaseStartDate
  );
  const disabilityRate = draft.disability.permanentDisabilityRate ?? 0;
  const future = calculateFuturePermanent(futureSegments, income, disabilityRate);

  const processedPeriods = [...temp.rows, ...processed.rows];

  const temporaryIncapacityTotal = temp.total;
  const processedPermanentTotal = processed.total;
  const futurePermanentTotal = future.total;

  const caregiver = calculateCaregiver(draft, life.probableLifeEndDate, warnings);
  const caregiverTotal = caregiver?.total ?? 0;

  const totalDamageBeforeFault = roundMoney(
    temporaryIncapacityTotal + processedPermanentTotal + futurePermanentTotal + caregiverTotal
  );

  const injuredFaultRatio = draft.liability.injuredFaultRatio ?? 0;
  // Kusur indirimi geçici İG ve maluliyet (işlemiş + işleyecek) için ayrı ayrı uygulanır.
  const temporaryFault = applyFault(temporaryIncapacityTotal, injuredFaultRatio);
  const permanentTotal = roundMoney(processedPermanentTotal + futurePermanentTotal);
  const permanentFault = applyFault(permanentTotal, injuredFaultRatio);
  // Bakıcı giderine de kusur indirimi ayrıca uygulanır.
  const caregiverFault = applyFault(caregiverTotal, injuredFaultRatio);
  const fault = {
    injuredFaultRate: temporaryFault.injuredFaultRate,
    faultDeductionAmount: roundMoney(
      temporaryFault.faultDeductionAmount +
        permanentFault.faultDeductionAmount +
        caregiverFault.faultDeductionAmount
    ),
    totalAfterFault: roundMoney(
      temporaryFault.totalAfterFault + permanentFault.totalAfterFault + caregiverFault.totalAfterFault
    ),
  };

  const psdTotal = sumPsd(draft.capitalValueDocuments);
  const psd = applyCapitalValueDeduction(fault.totalAfterFault, psdTotal, fault.injuredFaultRate);

  const finalCompensationBeforeInsurance = psd.totalAfterPSD;
  const insurance = calculateInsuranceDeductions(draft, finalCompensationBeforeInsurance, warnings);

  return {
    resolvedIncome: {
      incomeMode: income.incomeMode,
      monthlyNetAtEvent: income.monthlyNetAtEvent,
      monthlyNetAtCalculation: income.monthlyNetAtCalculation,
      dailyNetAtCalculation: income.dailyNetAtCalculation,
      coefficient: income.coefficient,
      eventDateMinWage: income.eventDateMinWage,
    },
    dailyNetIncome: income.dailyNetAtCalculation,
    processedPeriods,
    temporaryIncapacityPeriods: temp.rows,
    futurePeriods: future.rows,
    temporaryIncapacityTotal,
    processedPermanentTotal,
    futurePermanentTotal,
    totalDamageBeforeFault,
    injuredFaultRate: fault.injuredFaultRate,
    faultDeductionAmount: fault.faultDeductionAmount,
    totalAfterFault: fault.totalAfterFault,
    temporaryIncapacityFaultDeduction: temporaryFault.faultDeductionAmount,
    temporaryIncapacityAfterFault: temporaryFault.totalAfterFault,
    permanentTotal,
    permanentFaultDeduction: permanentFault.faultDeductionAmount,
    permanentAfterFault: permanentFault.totalAfterFault,
    caregiver,
    caregiverTotal,
    caregiverFaultDeduction: caregiverFault.faultDeductionAmount,
    caregiverAfterFault: caregiverFault.totalAfterFault,
    psdTotal: psd.psdTotal,
    psdDeductibleAfterFault: psd.psdDeductibleAfterFault,
    totalAfterPSD: psd.totalAfterPSD,
    lifeExpectancy: life,
    permanentDisabilityRate: disabilityRate,
    probableLifeEndDate: life.probableLifeEndDate,
    passivePhaseStartDate: life.passivePhaseStartDate,
    finalCompensationBeforeInsurance,
    insuranceDeductions: {
      zmts: insurance.zmts,
      casco: insurance.casco,
    },
    finalCompensationAfterInsurance: insurance.finalCompensationAfterInsurance,
    insuranceClaimContext: {
      claimAmountBeforeGarame: finalCompensationBeforeInsurance,
      claimAmountAfterInsurance: insurance.finalCompensationAfterInsurance,
      totalDamageBeforeFault,
      totalAfterFault: fault.totalAfterFault,
      totalAfterPSD: psd.totalAfterPSD,
      injuredFaultRate: fault.injuredFaultRate,
      garameInterestContext: insurance.garameInterestContext,
    },
    temporaryIncapacityGapIgnored: gapIgnored,
    temporaryIncapacityEffectiveRange,
    warnings,
  };
}
