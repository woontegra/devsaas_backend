import type { TrafficInjuryDraft } from "../types.js";
import { resolvePsdRule, resolveSocialAidRule, sgkDeduction } from "../psdRule.js";
import { calculateSgkRecourse } from "../sgkRecourse.js";
import { isWorkCalculationType } from "../types.js";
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

export function calculateTrafficInjury(input: TrafficInjuryDraft): TrafficInjuryCalculationResult {
  // Güvence Hesabı dosyalarında kasko şirketi yoktur; eski kayıtlarda kalmış kasko ödemesi hesaba girmez.
  const draft: TrafficInjuryDraft = input.calculationType === "GUARANTEE_FUND_INJURY" ? { ...input, cascoPayments: [] } : input;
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
    ...(draft.hospitalExpenses ?? []).filter((e) => e.paidBy !== "SGK").map((e) => ({ kind: "HOSPITAL" as const, e })),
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
  // SGK'nın karşıladığı hastane giderleri zarar olarak hesaba girmez; raporda bilgi olarak yazılır.
  const sgkCoveredExpenses = (draft.hospitalExpenses ?? [])
    .filter((e) => e.paidBy === "SGK" && typeof e.amount === "number" && e.amount > 0)
    .map((e) => ({ name: e.name?.trim() || "", amount: roundMoney(e.amount) }));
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

  // PSD ve sosyal yardım ödeneği için ortak mahsup kuralı (trafik: tamamı/yarısı/düşülmesin;
  // iş kazası: işveren / üçüncü kişi payı).
  const defendantTypes = new Map((draft.parties?.defendants ?? []).map((d) => [d.id, d.type as string]));
  const ruleParams = {
    work: isWorkCalculationType(draft.calculationType),
    parties: (draft.liability?.parties ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      type: defendantTypes.get(p.id) ?? "",
      faultRate: p.faultRatio,
    })),
    externalFaultRate: draft.liability?.externalFaultRatio ?? 0,
    settings: draft.psdSettings,
  };
  const psdRule = resolvePsdRule(ruleParams);

  // Sosyal yardım (SGK geçici iş göremezlik) ödeneği: varsayılan ödenek × kusur (yarım kuralı yok,
  // isteyen "yarısı" seçer); kusur sonrası geçici iş göremezlik zararından düşülür (0'ın altına inmez).
  const socialAidTotal = sumPsd(draft.sosyalYardimOdenekleri ?? []);
  const socialAidFaultApplied = sumPsd((draft.sosyalYardimOdenekleri ?? []).filter((d) => d.faultApplied));
  const aidRule = resolveSocialAidRule(ruleParams);
  const socialAidDeductible = sgkDeduction(socialAidTotal, socialAidFaultApplied, aidRule);
  const socialAidApplied = roundMoney(Math.min(socialAidDeductible, temporaryFault.totalAfterFault));
  const temporaryIncapacityAfterSocialAid = roundMoney(temporaryFault.totalAfterFault - socialAidApplied);
  const totalAfterSocialAid = roundMoney(fault.totalAfterFault - socialAidApplied);

  // PSD, ZMTS ve Kasko yalnızca kusur sonrası MALULİYET zararından düşülür (0'ın altına inmez).
  // Geçici iş göremezlik (ödenek sonrası) ve bakıcı gideri olduğu gibi kalır.
  const psdTotal = sumPsd(draft.capitalValueDocuments);
  const psdFaultApplied = sumPsd(draft.capitalValueDocuments.filter((d) => d.faultApplied));
  const psdDeduction = sgkDeduction(psdTotal, psdFaultApplied, psdRule);
  const psdOnPermanent = {
    psdTotal: roundMoney(psdTotal),
    psdDeductibleAfterFault: psdDeduction,
    totalAfterPSD: Math.max(0, roundMoney(permanentFault.totalAfterFault - psdDeduction)),
  };
  const permanentAfterPSD = psdOnPermanent.totalAfterPSD;
  const insurance = calculateInsuranceDeductions(draft, permanentAfterPSD, warnings);
  // SGK rücu: SGK'nın ödediklerinden davalıların payı ve faizi; üst sınır işçinin kusur sonrası maluliyet zararı.
  const sgkRecourse =
    draft.calculationType === "SGK_RECOURSE_INJURY"
      ? calculateSgkRecourse(
          draft.sgkRecourse,
          {
            death: false,
            parties: ruleParams.parties,
            externalFaultRate: ruleParams.externalFaultRate,
            calculationDate: draft.common.calculationDate,
            ceilingAmount: permanentFault.totalAfterFault,
          },
          warnings
        )
      : undefined;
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
    ...(sgkCoveredExpenses.length > 0 ? { sgkCoveredExpenses } : {}),
    otherExpensesTotal,
    otherExpensesFaultDeduction,
    otherExpensesAfterFault,
    caregiverFaultDeduction: caregiverFault.faultDeductionAmount,
    caregiverAfterFault: caregiverFault.totalAfterFault,
    psdTotal: psd.psdTotal,
    psdDeductibleAfterFault: psd.psdDeductibleAfterFault,
    psdRule: psdTotal > 0 ? psdRule : undefined,
    psdFaultApplied: psdFaultApplied > 0 ? psdFaultApplied : undefined,
    socialAidRule: socialAidTotal > 0 ? aidRule : undefined,
    socialAidFaultApplied: socialAidFaultApplied > 0 ? socialAidFaultApplied : undefined,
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
    ...(sgkRecourse ? { sgkRecourse } : {}),
    warnings,
  };
}
