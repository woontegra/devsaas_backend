import type { TrafficDeathDraft } from "../types.js";
import { applyFault } from "../trafficInjury/applyFault.js";
import { applyCapitalValueDeduction } from "../trafficInjury/applyCapitalValueDeduction.js";
import { accrueClaimantLegalPayment } from "../trafficInjury/calculateInsuranceDeductions.js";
import type { InsurancePaymentRecord } from "../types.js";
import { LEGAL_INTEREST_RATE_PERIODS } from "../../data/legalInterestRates.js";
import { actuarialDays360Inclusive } from "../trafficInjury/dayCount360.js";
import {
  addDaysIso,
  compareIso,
  minIso,
  splitByMinWagePeriods,
  type DateRange,
} from "../trafficInjury/dateUtils.js";
import { discountRawForKn, knRawForPeriod } from "../trafficInjury/knFormat.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import { calculateTrafficDeathSupportPeriods } from "./supportPeriods/calculateSupportPeriods.js";
import type { ShareEntry, SupportPeriod } from "./supportPeriods/types.js";
import { resolveMarriageProbability } from "./marriageProbability.js";
import { resolveDeathIncome } from "./resolveDeathIncome.js";
import { sumDeathExpenses } from "./deathExpenses.js";
import { computeGarameResponsibilityShares } from "./garameResponsibilityShares.js";
import { calculateEducationExpenseDeduction } from "./educationExpenseDeduction.js";
import type {
  ClaimantUpdatedPaymentDetail,
  TrafficDeathCalculationResult,
  TrafficDeathClaimantLoss,
  TrafficDeathFutureClaimantRow,
  TrafficDeathProcessedClaimantRow,
} from "./types.js";


/**
 * Pay oranları tüm aile için hesaplanır; dava dışı kişiler normal hesapta
 * hak sahibi zarar kartına ve nihai parasal toplamlara girmez.
 * Garame açıksa mevcut garame matematiği için dahil edilirler.
 * Muhtemel eş ve farazi çocuklar (SYNTHETIC) yalnızca pay oranını belirlemek içindir;
 * hiçbir zaman hak sahibi zarar kartına ve toplamlara girmez.
 */
function includeClaimantInLawsuitLosses(
  claimantStatus: TrafficDeathClaimantLoss["claimantStatus"],
  garameMode: boolean
): boolean {
  if (claimantStatus === "SYNTHETIC") return false;
  if (garameMode) return true;
  return claimantStatus !== "OUT_OF_CASE";
}

const RELATION_LABEL: Record<string, string> = {
  spouse: "Eş",
  mother: "Anne",
  father: "Baba",
  child: "Çocuk",
  sibling: "Kardeş",
  other: "Diğer",
};

function claimantMeta(
  key: string,
  draft: TrafficDeathDraft,
  columnKeys: Array<{ key: string; header: string; synthetic?: boolean }>
): {
  claimantName: string;
  relationLabel: string;
  claimantStatus: "PLAINTIFF" | "OUT_OF_CASE" | "SYNTHETIC" | null;
} {
  const ben = draft.beneficiaries.find((b) => b.id === key);
  if (ben) {
    return {
      claimantName: ben.fullName?.trim() || RELATION_LABEL[ben.relation] || key,
      relationLabel: RELATION_LABEL[ben.relation] ?? ben.relation,
      claimantStatus: ben.claimantStatus === "OUT_OF_CASE" ? "OUT_OF_CASE" : "PLAINTIFF",
    };
  }
  const col = columnKeys.find((c) => c.key === key);
  return {
    claimantName: col?.header ?? key,
    relationLabel: col?.header ?? key,
    claimantStatus: col?.synthetic ? "SYNTHETIC" : null,
  };
}

function claimantShareEntries(shares: Record<string, ShareEntry>): Array<[string, ShareEntry]> {
  return Object.entries(shares).filter(([key, entry]) => {
    if (key === "deceased") return false;
    return entry.percentage > 0 && Number.isFinite(entry.percentage);
  });
}

function insurancePaymentSlices(
  row: InsurancePaymentRecord
): Array<{ claimantId: string; principal: number; paymentDate: string }> {
  if (row.garameEnabled === true) {
    return (row.deathGarameRows ?? []).flatMap((person) => {
      const claimantId = person.claimantId?.trim() ?? "";
      const principal = person.paymentAmount ?? 0;
      const paymentDate = person.paymentDate?.trim() ?? "";
      if (!claimantId || principal <= 0 || !paymentDate) return [];
      return [{ claimantId, principal, paymentDate }];
    });
  }
  const claimantId = row.claimantId?.trim() ?? "";
  const principal = row.paymentAmount ?? 0;
  const paymentDate = row.paymentDate?.trim() ?? "";
  if (!claimantId || principal <= 0 || !paymentDate) return [];
  return [{ claimantId, principal, paymentDate }];
}

function hasEligibleInsurancePayment(rows: TrafficDeathDraft["zmtsPayments"]): boolean {
  return (rows ?? []).some((row) => {
    if (row.garameEnabled === true) return insurancePaymentSlices(row).length > 0;
    return Boolean(row.paymentDate?.trim()) && (row.paymentAmount ?? 0) > 0;
  });
}

function applyClaimantInsurancePayments(
  claimantLosses: TrafficDeathClaimantLoss[],
  draft: TrafficDeathDraft,
  warnings: string[]
): TrafficDeathClaimantLoss[] {
  const calculationDate = draft.common.calculationDate;
  const visible = new Set(claimantLosses.map((c) => c.claimantId));
  const zmts = new Map<string, ClaimantUpdatedPaymentDetail[]>();
  const casco = new Map<string, ClaimantUpdatedPaymentDetail[]>();

  const add = (
    target: Map<string, ClaimantUpdatedPaymentDetail[]>,
    slice: { claimantId: string; principal: number; paymentDate: string }
  ) => {
    if (!visible.has(slice.claimantId)) return;
    if (slice.paymentDate > calculationDate) return;
    const detail = accrueClaimantLegalPayment(
      slice.principal,
      slice.paymentDate,
      calculationDate,
      LEGAL_INTEREST_RATE_PERIODS,
      warnings
    );
    const list = target.get(slice.claimantId) ?? [];
    list.push(detail);
    target.set(slice.claimantId, list);
  };

  for (const row of draft.zmtsPayments ?? []) {
    for (const slice of insurancePaymentSlices(row)) add(zmts, slice);
  }
  for (const row of draft.cascoPayments ?? []) {
    for (const slice of insurancePaymentSlices(row)) add(casco, slice);
  }

  return claimantLosses.map((c) => {
    const zmtsDetails = zmts.get(c.claimantId) ?? [];
    const cascoDetails = casco.get(c.claimantId) ?? [];
    const updatedZmtsPaymentAmount = roundMoney(zmtsDetails.reduce((s, d) => s + d.updatedAmount, 0));
    const updatedCascoPaymentAmount = roundMoney(cascoDetails.reduce((s, d) => s + d.updatedAmount, 0));
    const afterMarriage = c.lossAfterCapitalValue ?? c.lossAfterEducationExpense ?? c.lossAfterMarriageProbability ?? 0;
    return {
      ...c,
      updatedZmtsPaymentAmount,
      updatedCascoPaymentAmount,
      lossAfterInsurancePayments: roundMoney(
        Math.max(0, afterMarriage - updatedZmtsPaymentAmount - updatedCascoPaymentAmount)
      ),
      ...(zmtsDetails.length > 0 ? { zmtsPaymentDetails: zmtsDetails } : {}),
      ...(cascoDetails.length > 0 ? { cascoPaymentDetails: cascoDetails } : {}),
    };
  });
}

/**
 * PSD / ZMTS / Kasko satırı varsa yaralanmadaki kademeli mahsup uygulanır
 * ve eski priorPayments tutarı ikinci kez düşülmez.
 * Üç kart da boşsa eski önceki ödeme mahsubu korunur.
 * Sosyal yardım hiçbir zaman düşülmez.
 */
function resolveDeathPaymentCards(params: {
  draft: TrafficDeathDraft;
  totalAfterMarriageProbability: number;
  totalAfterClaimantInsurance: number;
  deceasedFaultRate: number;
  deathExpenseTotal: number;
  legacyPrior: { total: number; applied: boolean };
  /** Hak sahibine bağlanmış ve kişi satırlarında zaten düşülmüş PSD */
  assignedPsd: { total: number; deductible: number };
  /** Hak sahibine bağlanmamış (eski kayıt) PSD: toplamdan düşülür */
  unassignedPsdTotal: number;
  warnings: string[];
}): Pick<
  TrafficDeathCalculationResult,
  | "priorPaymentsTotal"
  | "priorPaymentsApplied"
  | "finalCompensation"
  | "psdTotal"
  | "psdDeductibleAfterFault"
  | "totalAfterCapitalValue"
  | "insuranceDeductions"
> {
  const psdTotal = roundMoney(params.assignedPsd.total + params.unassignedPsdTotal);
  const active =
    psdTotal > 0 ||
    hasEligibleInsurancePayment(params.draft.zmtsPayments) ||
    hasEligibleInsurancePayment(params.draft.cascoPayments);
  if (!active) {
    return {
      priorPaymentsTotal: params.legacyPrior.total,
      priorPaymentsApplied: params.legacyPrior.applied,
      finalCompensation: roundMoney(
        Math.max(0, params.totalAfterMarriageProbability + params.deathExpenseTotal - params.legacyPrior.total)
      ),
    };
  }

  // Kişiye bağlı PSD satırlarda düşüldü; burada yalnızca bağlanmamış (eski kayıt) PSD düşülür.
  const psd = applyCapitalValueDeduction(
    params.totalAfterClaimantInsurance,
    params.unassignedPsdTotal,
    params.deceasedFaultRate
  );
  const finalCompensation = roundMoney(psd.totalAfterPSD + params.deathExpenseTotal);
  const gross = roundMoney(params.totalAfterMarriageProbability + params.deathExpenseTotal);
  const appliedMahsup = roundMoney(Math.max(0, gross - finalCompensation));
  return {
    psdTotal,
    psdDeductibleAfterFault: roundMoney(params.assignedPsd.deductible + psd.psdDeductibleAfterFault),
    totalAfterCapitalValue: psd.totalAfterPSD,
    priorPaymentsTotal: appliedMahsup,
    priorPaymentsApplied: appliedMahsup > 0,
    finalCompensation,
  };
}

function sumPriorPayments(draft: TrafficDeathDraft): { total: number; applied: boolean } {
  const items = draft.priorPayments ?? [];
  if (items.length === 0) return { total: 0, applied: false };
  const total = roundMoney(
    items.reduce((s, p) => s + (typeof p.amount === "number" && p.amount > 0 ? p.amount : 0), 0)
  );
  return { total, applied: total > 0 };
}

/** FUTURE destek dönemlerini takvim yılı + KN periodIndex ile kesiştir */
function splitFutureByKnYears(
  period: SupportPeriod,
  calculationDate: string
): Array<{ startDate: string; endDate: string; periodIndex: number }> {
  const futureStart = addDaysIso(calculationDate, 1);
  const start = compareIso(period.startDate, futureStart) < 0 ? futureStart : period.startDate;
  const end = period.endDate;
  if (compareIso(start, end) > 0) return [];

  const firstFutureYear = parseInt(futureStart.slice(0, 4), 10);
  const out: Array<{ startDate: string; endDate: string; periodIndex: number }> = [];
  let cursor = start;
  while (compareIso(cursor, end) <= 0) {
    const year = cursor.slice(0, 4);
    const yearEnd = minIso(`${year}-12-31`, end);
    const segmentYear = parseInt(year, 10);
    const periodIndex = segmentYear - firstFutureYear + 1;
    out.push({ startDate: cursor, endDate: yearEnd, periodIndex });
    if (compareIso(yearEnd, end) >= 0) break;
    cursor = addDaysIso(yearEnd, 1);
  }
  return out;
}

function accumulateClaimant(
  map: Map<string, TrafficDeathClaimantLoss>,
  row: {
    claimantId: string;
    claimantName: string;
    relationLabel: string;
    claimantStatus: TrafficDeathClaimantLoss["claimantStatus"];
    processed?: number;
    future?: number;
  }
) {
  const existing = map.get(row.claimantId);
  if (!existing) {
    map.set(row.claimantId, {
      claimantId: row.claimantId,
      claimantName: row.claimantName,
      relationLabel: row.relationLabel,
      claimantStatus: row.claimantStatus,
      processedLoss: roundMoney(row.processed ?? 0),
      futureLoss: roundMoney(row.future ?? 0),
      totalLoss: roundMoney((row.processed ?? 0) + (row.future ?? 0)),
    });
    return;
  }
  existing.processedLoss = roundMoney(existing.processedLoss + (row.processed ?? 0));
  existing.futureLoss = roundMoney(existing.futureLoss + (row.future ?? 0));
  existing.totalLoss = roundMoney(existing.processedLoss + existing.futureLoss);
}

/**
 * Garame (ZMTS/Kasko poliçe limitinin paylaştırılması) kendiliğinden çalışır:
 * dava dışı hak sahipleri de dahil hesap yapılır ve garame bu hesaptan çıkarılır
 * (dava dışı kişinin tazminatı ve limitten payı garame tablosunda yazılır).
 * Hak sahibi zararları ve genel toplam ise yalnızca davacılarla hesaplanır.
 */
export function calculateTrafficDeath(draft: TrafficDeathDraft): TrafficDeathCalculationResult {
  const withAll = calculateTrafficDeathPass(draft, true);
  const hasOutOfCase = (withAll.claimantLosses ?? []).some((c) => c.claimantStatus === "OUT_OF_CASE");
  if (!hasOutOfCase) return withAll;
  const plaintiffsOnly = calculateTrafficDeathPass(draft, false);
  return { ...plaintiffsOnly, garameResponsibilityShares: withAll.garameResponsibilityShares };
}

function calculateTrafficDeathPass(draft: TrafficDeathDraft, garameMode: boolean): TrafficDeathCalculationResult {
  const warnings: string[] = [];
  const support = calculateTrafficDeathSupportPeriods(draft);
  if (support.errors.length > 0) {
    throw new Error(support.errors.join(" · ") || "Destek dönemleri hesaplanamadı.");
  }

  const income = resolveDeathIncome(draft, warnings);
  const calcDate = draft.common.calculationDate;
  const columnKeys = support.columnKeys;
  const processedRows: TrafficDeathProcessedClaimantRow[] = [];
  const futureRows: TrafficDeathFutureClaimantRow[] = [];
  const lossMap = new Map<string, TrafficDeathClaimantLoss>();

  for (const period of support.periods) {
    if (!period.supportActive || !period.shares || Object.keys(period.shares).length === 0) {
      continue;
    }
    const claimants = claimantShareEntries(period.shares);
    if (claimants.length === 0) continue;

    if (period.periodType === "PAST") {
      const range: DateRange = { startDate: period.startDate, endDate: period.endDate };
      for (const wageSeg of splitByMinWagePeriods(range)) {
        const dayCount = actuarialDays360Inclusive(wageSeg.startDate, wageSeg.endDate);
        if (dayCount <= 0) continue;
        const monthlyNetIncome = income.getMonthlyNetForDate(wageSeg.startDate);
        const dailyNetIncome = dailyFromMonthly(monthlyNetIncome);
        const periodIncome = roundMoney(dailyNetIncome * dayCount);

        for (const [claimantId, share] of claimants) {
          const meta = claimantMeta(claimantId, draft, columnKeys);
          const periodDamage = roundMoney(periodIncome * (share.percentage / 100));
          processedRows.push({
            startDate: wageSeg.startDate,
            endDate: wageSeg.endDate,
            dayCount,
            monthlyNetIncome,
            dailyNetIncome,
            periodIncome,
            claimantId,
            claimantName: meta.claimantName,
            claimantStatus: meta.claimantStatus,
            relationLabel: meta.relationLabel,
            shareFraction: share.fraction,
            sharePercentage: share.percentage,
            supportRate: share.percentage,
            periodDamage,
            periodKind: "processed_support",
          });
          accumulateClaimant(lossMap, {
            claimantId,
            ...meta,
            processed: periodDamage,
          });
        }
      }
      continue;
    }

    // FUTURE — KN yıllarına bölünmüş destek dönemi
    for (const knSeg of splitFutureByKnYears(period, calcDate)) {
      const dayCount = actuarialDays360Inclusive(knSeg.startDate, knSeg.endDate);
      if (dayCount <= 0) continue;

      const monthlyNetIncome = income.monthlyNetAtCalculation;
      const dailyNetIncome = income.dailyNetAtCalculation;
      const knRaw = knRawForPeriod(knSeg.periodIndex);
      const discountRaw = discountRawForKn(knRaw);
      const increasedIncome = roundMoney(dailyNetIncome * dayCount * knRaw);
      const discountedIncome = roundMoney(increasedIncome / knRaw);

      for (const [claimantId, share] of claimants) {
        const meta = claimantMeta(claimantId, draft, columnKeys);
        const periodDamage = roundMoney(discountedIncome * (share.percentage / 100));
        futureRows.push({
          startDate: knSeg.startDate,
          endDate: knSeg.endDate,
          dayCount,
          monthlyNetIncome,
          dailyNetIncome,
          kn: knRaw,
          discountFactor: discountRaw,
          increasedIncome,
          discountedIncome,
          claimantId,
          claimantName: meta.claimantName,
          claimantStatus: meta.claimantStatus,
          relationLabel: meta.relationLabel,
          shareFraction: share.fraction,
          sharePercentage: share.percentage,
          periodDamage,
          periodKind: "future_support",
          periodIndex: knSeg.periodIndex,
        });
        accumulateClaimant(lossMap, {
          claimantId,
          ...meta,
          future: periodDamage,
        });
      }
    }
  }

  const processedTotal = roundMoney(
    processedRows
      .filter((r) => includeClaimantInLawsuitLosses(r.claimantStatus, garameMode))
      .reduce((s, r) => s + r.periodDamage, 0)
  );
  const futureTotal = roundMoney(
    futureRows
      .filter((r) => includeClaimantInLawsuitLosses(r.claimantStatus, garameMode))
      .reduce((s, r) => s + r.periodDamage, 0)
  );
  const totalSupportLoss = roundMoney(processedTotal + futureTotal);

  const deceasedFaultRate = applyFault(0, draft.deceasedFaultRate ?? 0).injuredFaultRate;

  const deathExpenses = sumDeathExpenses(draft, deceasedFaultRate);
  const prior = sumPriorPayments(draft);

  // Müteveffa asla claimant loss satırında olmamalı.
  // Kusur her hak sahibinin kendi toplamına bir kez uygulanır; toplama tekrar uygulanmaz.
  // Garame kapalıyken dava dışı kişiler bu kart/toplamlara girmez (pay oranlarında kalırlar).
  // Hak sahipleri dosya sırası (beneficiaries); alfabetik yeniden sıralama yapılmaz.
  const beneficiaryOrder = new Map(draft.beneficiaries.map((b, i) => [b.id, i]));
  // Yetiştirme gideri: kusur indiriminden ÖNCE babanınki babanın, annenin annenin toplam zararından düşülür;
  // kusur indirimi kalan tutara uygulanır.
  const educationExpenseDeduction = calculateEducationExpenseDeduction(draft);
  const rearingByClaimant = new Map<string, number>();
  if (educationExpenseDeduction?.status === "READY") {
    if (educationExpenseDeduction.father) {
      rearingByClaimant.set(educationExpenseDeduction.father.claimantId, educationExpenseDeduction.fatherTotal);
    }
    if (educationExpenseDeduction.mother) {
      rearingByClaimant.set(educationExpenseDeduction.mother.claimantId, educationExpenseDeduction.motherTotal);
    }
  }
  const filteredClaimants = [...lossMap.values()]
    .filter((c) => c.claimantId !== "deceased")
    .filter((c) => includeClaimantInLawsuitLosses(c.claimantStatus, garameMode))
    .map((c) => {
      const expense = rearingByClaimant.get(c.claimantId) ?? 0;
      const educationDeducted = expense > 0 ? roundMoney(Math.min(c.totalLoss, expense)) : 0;
      const baseForFault = roundMoney(c.totalLoss - educationDeducted);
      const fault = applyFault(baseForFault, deceasedFaultRate);
      return {
        ...c,
        ...(educationDeducted > 0 ? { educationExpenseDeductionAmount: educationDeducted } : {}),
        deceasedFaultRate: fault.injuredFaultRate,
        lossAfterDeceasedFault: fault.totalAfterFault,
      };
    })
    .sort((a, b) => {
      const ai = beneficiaryOrder.get(a.claimantId) ?? Number.MAX_SAFE_INTEGER;
      const bi = beneficiaryOrder.get(b.claimantId) ?? Number.MAX_SAFE_INTEGER;
      if (ai !== bi) return ai - bi;
      return a.claimantName.localeCompare(b.claimantName, "tr");
    });

  const totalAfterFault = roundMoney(
    filteredClaimants.reduce((s, c) => s + (c.lossAfterDeceasedFault ?? 0), 0)
  );
  const educationBeforeFaultTotal = roundMoney(
    filteredClaimants.reduce((s, c) => s + (c.educationExpenseDeductionAmount ?? 0), 0)
  );
  const faultDeductionAmount = roundMoney(totalSupportLoss - educationBeforeFaultTotal - totalAfterFault);

  const marriageProbability = resolveMarriageProbability(draft);
  const marriageRate = marriageProbability.applied ? marriageProbability.finalMarriageProbabilityRate : 0;
  const marriedClaimants = filteredClaimants.map((c) => {
    const afterFault = c.lossAfterDeceasedFault ?? 0;
    const applies = marriageProbability.applied && c.claimantId === marriageProbability.spouseClaimantId;
    const lossAfterMarriageProbability = applies
      ? roundMoney(afterFault * (1 - marriageRate / 100))
      : afterFault;
    return {
      ...c,
      marriageProbabilityApplied: applies,
      marriageProbabilityRate: applies ? marriageRate : 0,
      lossAfterMarriageProbability,
    };
  });
  // Yetiştirme gideri kusurdan önce düşüldü; buradan sonraki adımlar evlenme sonrası tutarla devam eder.
  const rearedClaimants = marriedClaimants.map((c) => ({
    ...c,
    lossAfterEducationExpense: c.lossAfterMarriageProbability ?? 0,
  }));
  // Peşin sermaye değeri: belge hangi hak sahibine bağlandıysa, müteveffa kusuru düşüldükten
  // sonra o kişinin zararından (evlenme ihtimali ve yetiştirme giderinden sonra, sigortadan önce) düşülür.
  const psdByClaimant = new Map<string, number>();
  const visibleIds = new Set(rearedClaimants.map((c) => c.claimantId));
  let unassignedPsdTotal = 0;
  for (const doc of draft.capitalValueDocuments ?? []) {
    const amount = typeof doc.amount === "number" && doc.amount > 0 ? doc.amount : 0;
    if (amount <= 0) continue;
    const id = doc.beneficiaryId?.trim() ?? "";
    if (!id) {
      unassignedPsdTotal += amount;
    } else if (visibleIds.has(id)) {
      psdByClaimant.set(id, (psdByClaimant.get(id) ?? 0) + amount);
    } else {
      warnings.push("Bir peşin sermaye değeri belgesi hesapta yer almayan bir kişiye bağlı; mahsup edilmedi.");
    }
  }
  const psdMultiplier = 1 - deceasedFaultRate / 100;
  const psdClaimants = rearedClaimants.map((c) => {
    const base = c.lossAfterEducationExpense ?? c.lossAfterMarriageProbability ?? 0;
    const gross = roundMoney(psdByClaimant.get(c.claimantId) ?? 0);
    if (gross <= 0) return c;
    const deduction = roundMoney(gross * psdMultiplier);
    return {
      ...c,
      capitalValueAmount: gross,
      capitalValueDeduction: deduction,
      lossAfterCapitalValue: roundMoney(Math.max(0, base - deduction)),
    };
  });
  const assignedPsd = {
    total: roundMoney([...psdByClaimant.values()].reduce((s, v) => s + v, 0)),
    deductible: roundMoney(psdClaimants.reduce((s, c) => s + (c.capitalValueDeduction ?? 0), 0)),
  };
  const claimantLosses = applyClaimantInsurancePayments(psdClaimants, draft, warnings);
  const totalAfterMarriageProbability = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.lossAfterMarriageProbability ?? 0), 0)
  );
  const totalAfterEducationExpense = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.lossAfterEducationExpense ?? 0), 0)
  );
  const educationExpenseDeductionTotal = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.educationExpenseDeductionAmount ?? 0), 0)
  );
  const updatedZmtsPaymentTotal = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.updatedZmtsPaymentAmount ?? 0), 0)
  );
  const updatedCascoPaymentTotal = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.updatedCascoPaymentAmount ?? 0), 0)
  );
  const totalAfterClaimantInsurance = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.lossAfterInsurancePayments ?? 0), 0)
  );
  const garameResponsibilityShares = computeGarameResponsibilityShares(claimantLosses, draft);
  const paymentCards = resolveDeathPaymentCards({
    draft,
    totalAfterMarriageProbability: totalAfterEducationExpense,
    totalAfterClaimantInsurance,
    deceasedFaultRate,
    deathExpenseTotal: deathExpenses.total,
    legacyPrior: prior,
    assignedPsd,
    unassignedPsdTotal: roundMoney(unassignedPsdTotal),
    warnings,
  });

  return {
    calculationType: "TRAFFIC_DEATH",
    resolvedIncome: {
      incomeMode: income.incomeMode,
      monthlyNetAtEvent: income.monthlyNetAtEvent,
      monthlyNetAtCalculation: income.monthlyNetAtCalculation,
      dailyNetAtCalculation: income.dailyNetAtCalculation,
      coefficient: income.coefficient,
      eventDateMinWage: income.eventDateMinWage,
    },
    dailyNetIncome: income.dailyNetAtCalculation,
    personLives: support.personLives,
    shareRatioPeriods: support.shareRatioPeriods,
    columnKeys: support.columnKeys,
    supportPeriods: support.periods,
    processedPeriods: processedRows,
    futurePeriods: futureRows,
    claimantLosses,
    processedTotal,
    futureTotal,
    totalSupportLoss,
    deceasedFaultRate,
    faultDeductionAmount,
    totalAfterFault,
    totalAfterMarriageProbability,
    totalAfterEducationExpense,
    educationExpenseDeductionTotal,
    updatedZmtsPaymentTotal,
    updatedCascoPaymentTotal,
    totalAfterClaimantInsurance,
    marriageProbability,
    deathExpenses,
    garameResponsibilityShares,
    educationExpenseDeduction: educationExpenseDeduction ?? undefined,
    ...paymentCards,
    warnings: [...warnings, ...support.warnings],
  };
}
