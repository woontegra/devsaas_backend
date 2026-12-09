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
import { increaseRateFor } from "./knFormat.js";
import type { OtherExpenseRow, TrafficInjuryCalculationResult } from "./types.js";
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
  const future = calculateFuturePermanent(futureSegments, income, disabilityRate, increaseRateFor(draft.calculationType));

  const processedPeriods = [...temp.rows, ...processed.rows];

  const temporaryIncapacityTotal = temp.total;
  const processedPermanentTotal = processed.total;
  const futurePermanentTotal = future.total;

  const caregiver = calculateCaregiver(draft, life.probableLifeEndDate, warnings);
  const caregiverTotal = caregiver?.total ?? 0;

  // Hastane ve yol masrafları: her biri ayrı ayrı davacı kusuru düşülerek nihai tazminata eklenir.
  const injuredFaultForExpenses = draft.liability.injuredFaultRatio ?? 0;
  const otherExpenses: OtherExpenseRow[] = [
    ...(draft.hospitalExpenses ?? []).map((e) => ({ kind: "HOSPITAL" as const, e })),
    ...(draft.travelExpenses ?? []).map((e) => ({ kind: "TRAVEL" as const, e })),
  ]
    .filter(({ e }) => typeof e.amount === "number" && e.amount > 0)
    .map(({ kind, e }) => {
      const f = applyFault(roundMoney(e.amount), injuredFaultForExpenses);
      return {
        kind,
        name: e.name?.trim() || "",
        amount: roundMoney(e.amount),
        faultDeduction: f.faultDeductionAmount,
        afterFault: f.totalAfterFault,
      };
    });
  const otherExpensesTotal = roundMoney(otherExpenses.reduce((s, r) => s + r.amount, 0));
  const otherExpensesFaultDeduction = roundMoney(otherExpenses.reduce((s, r) => s + r.faultDeduction, 0));
  const otherExpensesAfterFault = roundMoney(otherExpenses.reduce((s, r) => s + r.afterFault, 0));

  const totalDamageBeforeFault = roundMoney(
    temporaryIncapacityTotal + processedPermanentTotal + futurePermanentTotal + caregiverTotal + otherExpensesTotal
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
        caregiverFault.faultDeductionAmount +
        otherExpensesFaultDeduction
    ),
    totalAfterFault: roundMoney(
      temporaryFault.totalAfterFault +
        permanentFault.totalAfterFault +
        caregiverFault.totalAfterFault +
        otherExpensesAfterFault
    ),
  };

  // Sosyal yardım (SGK geçici iş göremezlik) ödeneği: davacının kusuru dışında kalan kısmı
  // kusur sonrası geçici iş göremezlik zararından düşülür (0'ın altına inmez).
  const socialAidTotal = sumPsd(draft.sosyalYardimOdenekleri ?? []);
  const socialAidDeductible = roundMoney(socialAidTotal * (1 - fault.injuredFaultRate / 100));
  const socialAidApplied = roundMoney(Math.min(socialAidDeductible, temporaryFault.totalAfterFault));
  const temporaryIncapacityAfterSocialAid = roundMoney(temporaryFault.totalAfterFault - socialAidApplied);
  const totalAfterSocialAid = roundMoney(fault.totalAfterFault - socialAidApplied);

  // PSD, ZMTS ve Kasko yalnızca kusur sonrası MALULİYET zararından düşülür (0'ın altına inmez).
  // Geçici iş göremezlik (ödenek sonrası) ve bakıcı gideri olduğu gibi kalır.
  const psdTotal = sumPsd(draft.capitalValueDocuments);
  const psdOnPermanent = applyCapitalValueDeduction(permanentFault.totalAfterFault, psdTotal, fault.injuredFaultRate);
  const permanentAfterPSD = psdOnPermanent.totalAfterPSD;
  const insurance = calculateInsuranceDeductions(draft, permanentAfterPSD, warnings);
  const permanentAfterInsurance = insurance.finalCompensationAfterInsurance;
  const otherAfterDeductions = roundMoney(
    temporaryIncapacityAfterSocialAid + caregiverFault.totalAfterFault + otherExpensesAfterFault
  );

  const finalCompensationBeforeInsurance = roundMoney(otherAfterDeductions + permanentAfterPSD);
  const finalCompensationAfterInsurance = roundMoney(otherAfterDeductions + permanentAfterInsurance);
  const psd = {
    psdTotal: psdOnPermanent.psdTotal,
    psdDeductibleAfterFault: psdOnPermanent.psdDeductibleAfterFault,
    totalAfterPSD: finalCompensationBeforeInsurance,
  };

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
    /** İşleyecek dönem artış/iskonto oranı (%): SGK rücu 5, diğerleri 10. */
    increaseRatePercent: Math.round((increaseRateFor(draft.calculationType) - 1) * 100),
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
    socialAidTotal,
    socialAidDeductible,
    socialAidApplied,
    temporaryIncapacityAfterSocialAid,
    totalAfterSocialAid,
    caregiver,
    caregiverTotal,
    otherExpenses,
    otherExpensesTotal,
    otherExpensesFaultDeduction,
    otherExpensesAfterFault,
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
      work: insurance.work,
    },
    finalCompensationAfterInsurance,
    permanentAfterPSD,
    permanentAfterInsurance,
    insuranceClaimContext: {
      claimAmountBeforeGarame: finalCompensationBeforeInsurance,
      claimAmountAfterInsurance: finalCompensationAfterInsurance,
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
