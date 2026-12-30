import type { TrafficDeathDraft } from "../types.js";
import { applyFault } from "../trafficInjury/applyFault.js";
import { resolveClaimantOwnFault, responsiblePartyLabel } from "../trafficDeathFaultRates.js";
import { resolvePsdRule, sgkDeduction, type PsdRuleResult } from "../psdRule.js";
import { calculateSgkRecourse } from "../sgkRecourse.js";
import { calculateGuaranteeRecourse } from "../guaranteeRecourse.js";
import { isWorkCalculationType } from "../types.js";
import { accrueClaimantLegalPayment } from "../trafficInjury/calculateInsuranceDeductions.js";
import type { InsurancePaymentRecord } from "../types.js";
import { LEGAL_INTEREST_RATE_PERIODS } from "../../data/legalInterestRates.js";
import { actuarialDays360Inclusive } from "../trafficInjury/dayCount360.js";
import { suggestedPassivePhaseAge } from "../trafficInjury/resolveLifeExpectancy.js";
import {
  addDaysIso,
  addYearsToIso,
  compareIso,
  minIso,
  minWageBoundaryDates,
  splitRangeByBoundaries,
  type DateRange,
} from "../trafficInjury/dateUtils.js";
import { discountRawForKn, increaseRateFor, knRawForPeriod } from "../trafficInjury/knFormat.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import { calculateTrafficDeathSupportPeriods } from "./supportPeriods/calculateSupportPeriods.js";
import type { ShareEntry, SupportPeriod } from "./supportPeriods/types.js";
import { resolveMarriageProbability } from "./marriageProbability.js";
import { resolveDeathIncome } from "./resolveDeathIncome.js";
import { incomeDetailOf, futureIncomeRefDate } from "../incomeCore.js";
import { sumDeathExpenses } from "./deathExpenses.js";
import { computeGarameResponsibilityShares, garameBase } from "./garameResponsibilityShares.js";
import { calculateEducationExpenseDeduction } from "./educationExpenseDeduction.js";
import { convertPaymentRecords, resolveForeignCurrency } from "../foreignCurrency.js";
import { resolveProcessedYearEnd } from "../trafficInjury/buildProcessedPeriods.js";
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
  const work = new Map<string, ClaimantUpdatedPaymentDetail[]>();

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
  for (const row of draft.workInsurerPayments ?? []) {
    for (const slice of insurancePaymentSlices(row)) add(work, slice);
  }

  return claimantLosses.map((c) => {
    const zmtsDetails = zmts.get(c.claimantId) ?? [];
    const cascoDetails = casco.get(c.claimantId) ?? [];
    const updatedZmtsPaymentAmount = roundMoney(zmtsDetails.reduce((s, d) => s + d.updatedAmount, 0));
    const updatedCascoPaymentAmount = roundMoney(cascoDetails.reduce((s, d) => s + d.updatedAmount, 0));
    const workDetails = work.get(c.claimantId) ?? [];
    const updatedWorkPaymentAmount = roundMoney(workDetails.reduce((s, d) => s + d.updatedAmount, 0));
    const afterMarriage = c.lossAfterCapitalValue ?? c.lossAfterEducationExpense ?? c.lossAfterMarriageProbability ?? 0;
    return {
      ...c,
      updatedZmtsPaymentAmount,
      updatedCascoPaymentAmount,
      ...(updatedWorkPaymentAmount > 0 ? { updatedWorkPaymentAmount } : {}),
      lossAfterInsurancePayments: roundMoney(
        Math.max(0, afterMarriage - updatedZmtsPaymentAmount - updatedCascoPaymentAmount - updatedWorkPaymentAmount)
      ),
      ...(zmtsDetails.length > 0 ? { zmtsPaymentDetails: zmtsDetails } : {}),
      ...(cascoDetails.length > 0 ? { cascoPaymentDetails: cascoDetails } : {}),
      ...(workDetails.length > 0 ? { workPaymentDetails: workDetails } : {}),
    };
  });
}

/** PSD açıklamasında davalı türünün adı */
const RESPONSIBLE_LABEL: Record<string, string> = {
  INDIVIDUAL_DRIVER: "Gerçek kişi şoför",
  INDIVIDUAL_VEHICLE_OWNER: "Gerçek kişi araç sahibi",
  CORPORATE_VEHICLE_OWNER: "Tüzel kişi araç sahibi",
  EMPLOYER: "İşveren",
  SUBCONTRACTOR: "Alt işveren / taşeron",
  EMPLOYER_REPRESENTATIVE: "İşveren yetkilisi / diğer",
};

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
  psdRule: PsdRuleResult;
  deathExpenseTotal: number;
  legacyPrior: { total: number; applied: boolean };
  /** Hak sahibine bağlanmış ve kişi satırlarında zaten düşülmüş PSD */
  assignedPsd: { total: number; deductible: number };
  /** Hak sahibine bağlanmamış (eski kayıt) PSD: toplamdan düşülür */
  unassignedPsdTotal: number;
  /** Bağlanmamış PSD'nin SGK'ca kusur uygulanmış kısmı */
  unassignedPsdFaultApplied: number;
  warnings: string[];
}): Pick<
  TrafficDeathCalculationResult,
  | "priorPaymentsTotal"
  | "priorPaymentsApplied"
  | "finalCompensation"
  | "psdTotal"
  | "psdDeductibleAfterFault"
  | "totalAfterCapitalValue"
  | "psdRule"
  | "insuranceDeductions"
> {
  const psdTotal = roundMoney(params.assignedPsd.total + params.unassignedPsdTotal);
  const active =
    psdTotal > 0 ||
    hasEligibleInsurancePayment(params.draft.zmtsPayments) ||
    hasEligibleInsurancePayment(params.draft.cascoPayments) ||
    hasEligibleInsurancePayment(params.draft.workInsurerPayments);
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
  const unassignedDeduction = sgkDeduction(params.unassignedPsdTotal, params.unassignedPsdFaultApplied, params.psdRule);
  const psd = {
    psdDeductibleAfterFault: unassignedDeduction,
    totalAfterPSD: Math.max(0, roundMoney(params.totalAfterClaimantInsurance - unassignedDeduction)),
  };
  const finalCompensation = roundMoney(psd.totalAfterPSD + params.deathExpenseTotal);
  const gross = roundMoney(params.totalAfterMarriageProbability + params.deathExpenseTotal);
  const appliedMahsup = roundMoney(Math.max(0, gross - finalCompensation));
  return {
    psdTotal,
    psdDeductibleAfterFault: roundMoney(params.assignedPsd.deductible + psd.psdDeductibleAfterFault),
    psdRule: psdTotal > 0 ? params.psdRule : undefined,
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
  calculationDate: string,
  passiveStart: string | null = null
): Array<{ startDate: string; endDate: string; periodIndex: number; phase?: "ACTIVE" | "PASSIVE" }> {
  const futureStart = addDaysIso(calculationDate, 1);
  const start = compareIso(period.startDate, futureStart) < 0 ? futureStart : period.startDate;
  const end = period.endDate;
  if (compareIso(start, end) > 0) return [];

  const firstFutureYear = parseInt(futureStart.slice(0, 4), 10);
  const out: Array<{ startDate: string; endDate: string; periodIndex: number; phase?: "ACTIVE" | "PASSIVE" }> = [];
  let cursor = start;
  while (compareIso(cursor, end) <= 0) {
    const year = cursor.slice(0, 4);
    const yearEnd = minIso(`${year}-12-31`, end);
    const segmentYear = parseInt(year, 10);
    const periodIndex = segmentYear - firstFutureYear + 1;
    // Pasif dönem başlangıcında yapısal bölme (aynı yıl, aynı KN; hesap değişmez).
    if (passiveStart && compareIso(passiveStart, cursor) > 0 && compareIso(passiveStart, yearEnd) <= 0) {
      out.push({ startDate: cursor, endDate: addDaysIso(passiveStart, -1), periodIndex, phase: "ACTIVE" });
      out.push({ startDate: passiveStart, endDate: yearEnd, periodIndex, phase: "PASSIVE" });
    } else {
      const phase = passiveStart ? (compareIso(cursor, passiveStart) >= 0 ? "PASSIVE" : "ACTIVE") : undefined;
      out.push({ startDate: cursor, endDate: yearEnd, periodIndex, ...(phase ? { phase } : {}) });
    }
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
 * Garame (ZMTS/Kasko/İş kazası sigortası poliçe limitinin paylaştırılması) kendiliğinden çalışır:
 * dava dışı hak sahipleri de dahil hesap yapılır. Garame gerekiyorsa sonuç budur; dava dışı
 * kişilerin hesabı da bütün tablolarda "Dava dışı" olarak görünür (garamenin nasıl bulunduğu
 * görülebilsin diye). Garame gerekmiyorsa hesap yalnız davacılarla yeniden yapılır.
 */
export function calculateTrafficDeath(rawInput: TrafficDeathDraft): TrafficDeathCalculationResult {
  // Yabancı para birimiyle hesap: TL girilen sigorta şirketi ödemeleri ve kişi başı limitleri kurla çevrilir.
  const fx = resolveForeignCurrency(rawInput);
  const convGarame = <T extends { personLimit?: number } | undefined>(g: T): T =>
    g && typeof g.personLimit === "number" && fx?.rate ? { ...g, personLimit: Math.round((g.personLimit / fx.rate) * 100) / 100 } : g;
  const input: TrafficDeathDraft =
    fx?.rate
      ? {
          ...rawInput,
          zmtsPayments: convertPaymentRecords(rawInput.zmtsPayments, fx.rate) ?? [],
          cascoPayments: convertPaymentRecords(rawInput.cascoPayments, fx.rate) ?? [],
          ...(rawInput.workInsurerPayments ? { workInsurerPayments: convertPaymentRecords(rawInput.workInsurerPayments, fx.rate) } : {}),
          zmtsGarame: convGarame(rawInput.zmtsGarame),
          cascoGarame: convGarame(rawInput.cascoGarame),
          workGarame: convGarame(rawInput.workGarame),
        }
      : rawInput;
  // Güvence Hesabı dosyalarında kasko şirketi yoktur; eski kayıtlarda kalmış kasko ödemesi hesaba girmez.
  // Güvence Hesabı rücu dosyalarında sigorta şirketi yoktur; bütün hak sahipleri dava dışıdır ve hesapta kalır.
  const draft: TrafficDeathDraft =
    input.calculationType === "GUARANTEE_FUND_DEATH"
      ? { ...input, cascoPayments: [] }
      : input.calculationType === "GUARANTEE_RECOURSE_DEATH"
        ? { ...input, zmtsPayments: [], cascoPayments: [], workInsurerPayments: [], zmtsGarame: undefined, cascoGarame: undefined, workGarame: undefined }
        : input;
  const withAll = calculateTrafficDeathPass(draft, true);
  if (draft.calculationType === "GUARANTEE_RECOURSE_DEATH") return withAll;
  const shares = withAll.garameResponsibilityShares;
  if (shares?.zmts || shares?.casco || shares?.work) return withAll;
  const hasOutOfCase = (withAll.claimantLosses ?? []).some((c) => c.claimantStatus === "OUT_OF_CASE");
  return hasOutOfCase ? calculateTrafficDeathPass(draft, false) : withAll;
}

function calculateTrafficDeathPass(draft: TrafficDeathDraft, garameMode: boolean): TrafficDeathCalculationResult {
  const warnings: string[] = [];
  // Seçimlik: işlemiş dönem hesap tarihinin yılı sonuna kadar uzatılırsa destek dönemleri, gelir ve yetiştirme gideri
  // 31.12'ye göre ayrılır; ödemelerin güncellenmesi, evlenme ihtimali yaşı vb. gerçek hesap tarihinde kalır.
  const processedYearEnd = resolveProcessedYearEnd(draft.common);
  if (draft.common.extendProcessedToYearEnd === true && !processedYearEnd) {
    warnings.push("İşlemiş dönem yıl sonuna uzatılamadı: hesap yılının yıl sonu asgari ücreti tabloda yok.");
  }
  const lossDraft: TrafficDeathDraft = processedYearEnd
    ? { ...draft, common: { ...draft.common, calculationDate: processedYearEnd } }
    : draft;
  const support = calculateTrafficDeathSupportPeriods(lossDraft);
  if (support.errors.length > 0) {
    throw new Error(support.errors.join(" · ") || "Destek dönemleri hesaplanamadı.");
  }

  // Pasif dönem: bu tarihten sonra gelir, seçilen gelir türünden bağımsız olarak net asgari ücrettir.
  const passivePhaseAge =
    typeof draft.passivePhaseAge === "number" && Number.isFinite(draft.passivePhaseAge)
      ? draft.passivePhaseAge
      : suggestedPassivePhaseAge(draft.calculationType, draft.deceased.gender);
  const passivePhaseStartDate = draft.deceased.birthDate ? addYearsToIso(draft.deceased.birthDate, passivePhaseAge) : null;
  const income = resolveDeathIncome(lossDraft, warnings, passivePhaseStartDate);
  const calcDate = lossDraft.common.calculationDate;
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
      const cuts = [...minWageBoundaryDates(range.startDate, range.endDate), ...income.extraBoundaries(range.startDate, range.endDate)];
      for (const wageSeg of splitRangeByBoundaries(range, cuts)) {
        const dayCount = actuarialDays360Inclusive(wageSeg.startDate, wageSeg.endDate);
        if (dayCount <= 0) continue;
        const inc = income.breakdownForDate(wageSeg.startDate);
        const monthlyNetIncome = inc.monthly;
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
            ...(passivePhaseStartDate ? { phase: inc.passive ? ("PASSIVE" as const) : ("ACTIVE" as const) } : {}),
            incomeDetail: incomeDetailOf(inc),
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
    for (const knSeg of splitFutureByKnYears(period, calcDate, passivePhaseStartDate)) {
      const dayCount = actuarialDays360Inclusive(knSeg.startDate, knSeg.endDate);
      if (dayCount <= 0) continue;

      // Gelir, o yılın asgari ücreti belliyse o yılın ücretiyle, değilse son bilinen asgari ücretle bulunur
      // (pasif dönemde net asgari ücret).
      const inc = income.breakdownForDate(futureIncomeRefDate(calcDate, knSeg.startDate), knSeg.phase === "PASSIVE" ? "PASSIVE" : "ACTIVE");
      const monthlyNetIncome = inc.monthly;
      const dailyNetIncome = dailyFromMonthly(monthlyNetIncome);
      const knRaw = knRawForPeriod(knSeg.periodIndex, increaseRateFor(draft.calculationType));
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
          ...(knSeg.phase ? { phase: knSeg.phase } : {}),
          incomeDetail: incomeDetailOf(inc),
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

  const deathExpenses = sumDeathExpenses(draft, deceasedFaultRate, {
    work: isWorkCalculationType(draft.calculationType),
    parties: (draft.responsibleParties ?? []).map((p) => ({
      id: p.id,
      name: responsiblePartyLabel(p, draft.responsibleParties ?? [], RESPONSIBLE_LABEL),
      type: p.type,
      faultRate: p.faultRatio,
    })),
  });
  const prior = sumPriorPayments(draft);

  // Müteveffa asla claimant loss satırında olmamalı.
  // Kusur her hak sahibinin kendi toplamına bir kez uygulanır; toplama tekrar uygulanmaz.
  // Garame kapalıyken dava dışı kişiler bu kart/toplamlara girmez (pay oranlarında kalırlar).
  // Hak sahipleri dosya sırası (beneficiaries); alfabetik yeniden sıralama yapılmaz.
  const beneficiaryOrder = new Map(draft.beneficiaries.map((b, i) => [b.id, i]));
  // Yetiştirme gideri: kusur indiriminden ÖNCE babanınki babanın, annenin annenin toplam zararından düşülür;
  // kusur indirimi kalan tutara uygulanır.
  const educationExpenseDeduction = calculateEducationExpenseDeduction(lossDraft);
  const rearingByClaimant = new Map<string, number>();
  if (educationExpenseDeduction?.status === "READY") {
    if (educationExpenseDeduction.father) {
      rearingByClaimant.set(educationExpenseDeduction.father.claimantId, educationExpenseDeduction.fatherTotal);
    }
    if (educationExpenseDeduction.mother) {
      rearingByClaimant.set(educationExpenseDeduction.mother.claimantId, educationExpenseDeduction.motherTotal);
    }
  }
  // Kazada kusurlu hak sahibi: kendi kusuru, müteveffa kusuruyla aynı adımda (yetiştirme giderinden sonra,
  // evlenme ihtimalinden önce) düşülür. Varsayılan yalnız kendi tazminatından; seçilirse tüm hak sahiplerinden.
  const claimantOwnFault = resolveClaimantOwnFault(draft);
  const filteredClaimants = [...lossMap.values()]
    .filter((c) => c.claimantId !== "deceased")
    .filter((c) => includeClaimantInLawsuitLosses(c.claimantStatus, garameMode))
    .map((c) => {
      const expense = rearingByClaimant.get(c.claimantId) ?? 0;
      const educationDeducted = expense > 0 ? roundMoney(Math.min(c.totalLoss, expense)) : 0;
      const baseForFault = roundMoney(c.totalLoss - educationDeducted);
      const ownRate =
        claimantOwnFault && (claimantOwnFault.applyToAll || claimantOwnFault.claimantId === c.claimantId)
          ? claimantOwnFault.rate
          : 0;
      const fault = applyFault(baseForFault, deceasedFaultRate + ownRate);
      return {
        ...c,
        ...(educationDeducted > 0 ? { educationExpenseDeductionAmount: educationDeducted } : {}),
        ...(ownRate > 0 ? { claimantOwnFaultRate: ownRate } : {}),
        deceasedFaultRate,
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
  let unassignedPsdFaultApplied = 0;
  const psdAppliedByClaimant = new Map<string, number>();
  for (const doc of draft.capitalValueDocuments ?? []) {
    const amount = typeof doc.amount === "number" && doc.amount > 0 ? doc.amount : 0;
    if (amount <= 0) continue;
    const id = doc.beneficiaryId?.trim() ?? "";
    if (!id) {
      unassignedPsdTotal += amount;
      if (doc.faultApplied) unassignedPsdFaultApplied += amount;
    } else if (visibleIds.has(id)) {
      psdByClaimant.set(id, (psdByClaimant.get(id) ?? 0) + amount);
      if (doc.faultApplied) psdAppliedByClaimant.set(id, (psdAppliedByClaimant.get(id) ?? 0) + amount);
    } else if (!draft.beneficiaries.some((b) => b.id === id && b.claimantStatus === "OUT_OF_CASE")) {
      // Dava dışı kişinin belgesi yalnız garame hesabında kullanılır; garame yoksa uyarı gerekmez.
      warnings.push("Bir peşin sermaye değeri belgesi hesapta yer almayan bir kişiye bağlı; mahsup edilmedi.");
    }
  }
  const psdRule = resolvePsdRule({
    work: isWorkCalculationType(draft.calculationType),
    parties: (draft.responsibleParties ?? []).map((p) => ({
      id: p.id,
      name: responsiblePartyLabel(p, draft.responsibleParties ?? [], RESPONSIBLE_LABEL),
      type: p.type,
      faultRate: p.faultRatio,
    })),
    externalFaultRate: draft.externalFaultRate ?? 0,
    settings: draft.psdSettings,
  });
  const psdClaimants = rearedClaimants.map((c) => {
    const base = c.lossAfterEducationExpense ?? c.lossAfterMarriageProbability ?? 0;
    const gross = roundMoney(psdByClaimant.get(c.claimantId) ?? 0);
    if (gross <= 0) return c;
    const applied = roundMoney(psdAppliedByClaimant.get(c.claimantId) ?? 0);
    const deduction = sgkDeduction(gross, applied, psdRule);
    return {
      ...c,
      capitalValueAmount: gross,
      ...(applied > 0 ? { capitalValueFaultApplied: applied } : {}),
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
  const updatedWorkPaymentTotal = roundMoney(
    claimantLosses.reduce((s, c) => s + (c.updatedWorkPaymentAmount ?? 0), 0)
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
    psdRule,
    deathExpenseTotal: deathExpenses.total,
    legacyPrior: prior,
    assignedPsd,
    unassignedPsdTotal: roundMoney(unassignedPsdTotal),
    unassignedPsdFaultApplied: roundMoney(unassignedPsdFaultApplied),
    warnings,
  });

  // SGK rücu: SGK'nın ödediklerinden davalıların payı ve faizi; üst sınır hak sahiplerinin kusur sonrası zararı.
  const sgkRecourse =
    draft.calculationType === "SGK_RECOURSE_DEATH"
      ? calculateSgkRecourse(
          draft.sgkRecourse,
          {
            death: true,
            parties: (draft.responsibleParties ?? []).map((p) => ({
              id: p.id,
              name: responsiblePartyLabel(p, draft.responsibleParties ?? [], RESPONSIBLE_LABEL),
              type: p.type,
              faultRate: p.faultRatio,
            })),
            externalFaultRate: draft.externalFaultRate ?? 0,
            calculationDate: draft.common.calculationDate,
            ceilingAmount: totalAfterFault,
          },
          warnings
        )
      : undefined;

  // Güvence Hesabı rücu: her hak sahibine yapılan ödeme o hak sahibinin hesaplanan zararıyla,
  // gider ödemeleri kusur sonrası ölüm öncesi tedavi ve cenaze giderleriyle sınırlıdır.
  const guaranteeRecourse =
    draft.calculationType === "GUARANTEE_RECOURSE_DEATH"
      ? calculateGuaranteeRecourse(
          draft.guaranteeRecourse,
          {
            death: true,
            eventDate: draft.common.eventDate,
            calculationDate: draft.common.calculationDate,
            defendants: (draft.responsibleParties ?? []).map((p) => ({
              name: responsiblePartyLabel(p, draft.responsibleParties ?? [], RESPONSIBLE_LABEL),
              faultRate: p.faultRatio ?? 0,
            })),
            targets: [
              ...claimantLosses
                .filter((c) => c.claimantStatus !== "SYNTHETIC")
                .map((c) => ({ key: c.claimantId, label: `${c.claimantName}${c.relationLabel ? ` (${c.relationLabel})` : ""}`, loss: garameBase(c) })),
              { key: "EXPENSES", label: "Ölüm öncesi tedavi ve cenaze giderleri", loss: roundMoney(deathExpenses.total) },
            ],
          },
          warnings
        )
      : undefined;

  const fxInfo = resolveForeignCurrency(draft);
  return {
    ...(fxInfo ? { foreignCurrency: { code: fxInfo.code, symbol: fxInfo.symbol, name: fxInfo.name, rate: fxInfo.rate, rateDate: fxInfo.rateDate, rateAuto: fxInfo.rateAuto, passiveMonthly: fxInfo.passiveMonthly } } : {}),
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
    passivePhaseAge,
    passivePhaseStartDate,
    increaseRatePercent: Math.round((increaseRateFor(draft.calculationType) - 1) * 100),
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
    ...(claimantOwnFault ? { claimantOwnFault } : {}),
    faultDeductionAmount,
    totalAfterFault,
    totalAfterMarriageProbability,
    totalAfterEducationExpense,
    educationExpenseDeductionTotal,
    updatedZmtsPaymentTotal,
    updatedCascoPaymentTotal,
    ...(updatedWorkPaymentTotal > 0 ? { updatedWorkPaymentTotal } : {}),
    totalAfterClaimantInsurance,
    marriageProbability,
    deathExpenses,
    garameResponsibilityShares,
    educationExpenseDeduction: educationExpenseDeduction ?? undefined,
    ...(processedYearEnd ? { processedYearEndDate: processedYearEnd } : {}),
    ...paymentCards,
    ...(sgkRecourse ? { sgkRecourse } : {}),
    ...(guaranteeRecourse ? { guaranteeRecourse } : {}),
    warnings: [...warnings, ...support.warnings],
  };
}
