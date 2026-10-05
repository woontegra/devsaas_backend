import type { InsurancePaymentRecord, TrafficDeathDraft } from "../types.js";
import { isGarameEnabled } from "../trafficInjury/insuranceGarame.js";
import { roundMoney } from "../trafficInjury/money.js";
import type {
  TrafficDeathClaimantLoss,
  TrafficDeathGarameResponsibilityGroup,
  TrafficDeathGarameResponsibilityShareRow,
  TrafficDeathGarameResponsibilityShares,
} from "./types.js";

function resolvePersonLimit(enabledRows: InsurancePaymentRecord[]): number {
  for (const row of enabledRows) {
    for (const person of row.deathGarameRows ?? []) {
      const limit = person.liabilityLimit;
      if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
        return roundMoney(limit);
      }
    }
    const parent = row.liabilityLimit;
    if (typeof parent === "number" && Number.isFinite(parent) && parent > 0) {
      return roundMoney(parent);
    }
  }
  return 0;
}

function participantClaimants(
  claimantLosses: TrafficDeathClaimantLoss[],
  enabledRows: InsurancePaymentRecord[]
): TrafficDeathClaimantLoss[] {
  const ids = new Set<string>();
  for (const row of enabledRows) {
    for (const person of row.deathGarameRows ?? []) {
      const id = person.claimantId?.trim() ?? "";
      if (id) ids.add(id);
    }
  }
  if (ids.size === 0) return claimantLosses;
  return claimantLosses.filter((c) => ids.has(c.claimantId));
}

function adjustShareRemainder(
  shares: TrafficDeathGarameResponsibilityShareRow[],
  personLimit: number,
  totalRemainingLoss: number
): TrafficDeathGarameResponsibilityShareRow[] {
  if (shares.length === 0 || totalRemainingLoss <= 0 || personLimit <= 0) return shares;
  const sum = roundMoney(shares.reduce((s, row) => s + row.responsibilityShare, 0));
  const drift = roundMoney(personLimit - sum);
  if (drift === 0) return shares;
  const last = shares.length - 1;
  return shares.map((row, i) =>
    i === last
      ? { ...row, responsibilityShare: roundMoney(row.responsibilityShare + drift) }
      : row
  );
}

/**
 * Mahsup sonrası kalan zarar oranına göre kişi başı limit × oran = sorumluluk payı.
 * finalCompensation / mahsup tutarlarını değiştirmez.
 */
export function buildGarameResponsibilityGroup(
  claimantLosses: TrafficDeathClaimantLoss[],
  payments: InsurancePaymentRecord[] | undefined
): TrafficDeathGarameResponsibilityGroup | null {
  const enabled = (payments ?? []).filter(isGarameEnabled);
  if (enabled.length === 0) return null;

  const participants = participantClaimants(claimantLosses, enabled);
  const personLimit = resolvePersonLimit(enabled);
  const totalRemainingLoss = roundMoney(
    participants.reduce((s, c) => s + (c.lossAfterInsurancePayments ?? 0), 0)
  );

  const rawShares: TrafficDeathGarameResponsibilityShareRow[] = participants.map((c) => {
    const remainingLoss = roundMoney(c.lossAfterInsurancePayments ?? 0);
    const garameRatio =
      totalRemainingLoss > 0 && Number.isFinite(remainingLoss / totalRemainingLoss)
        ? remainingLoss / totalRemainingLoss
        : 0;
    const safeRatio = Number.isFinite(garameRatio) ? garameRatio : 0;
    return {
      claimantId: c.claimantId,
      claimantName: c.claimantName,
      relationLabel: c.relationLabel,
      claimantStatus: c.claimantStatus,
      remainingLoss,
      garameRatio: safeRatio,
      personLimit,
      responsibilityShare: roundMoney(safeRatio * personLimit),
    };
  });

  return {
    totalRemainingLoss,
    personLimit,
    shares: adjustShareRemainder(rawShares, personLimit, totalRemainingLoss),
  };
}

export function computeGarameResponsibilityShares(
  claimantLosses: TrafficDeathClaimantLoss[],
  draft: Pick<TrafficDeathDraft, "zmtsPayments" | "cascoPayments">
): TrafficDeathGarameResponsibilityShares {
  return {
    zmts: buildGarameResponsibilityGroup(claimantLosses, draft.zmtsPayments),
    casco: buildGarameResponsibilityGroup(claimantLosses, draft.cascoPayments),
  };
}

/**
 * Cap / normalize sonrası kalan zararlar değişince, saklanan kişi başı limit ile payları yeniler.
 */
function orderSharesByClaimantLosses(
  shares: TrafficDeathGarameResponsibilityShareRow[],
  claimantLosses: TrafficDeathClaimantLoss[]
): TrafficDeathGarameResponsibilityShareRow[] {
  const byId = new Map(shares.map((row) => [row.claimantId, row]));
  const ordered: TrafficDeathGarameResponsibilityShareRow[] = [];
  for (const claimant of claimantLosses) {
    const row = byId.get(claimant.claimantId);
    if (!row) continue;
    ordered.push(row);
    byId.delete(claimant.claimantId);
  }
  for (const row of byId.values()) ordered.push(row);
  return ordered;
}

export function rescaleGarameResponsibilityShares(
  existing: TrafficDeathGarameResponsibilityShares | undefined,
  claimantLosses: TrafficDeathClaimantLoss[]
): TrafficDeathGarameResponsibilityShares | undefined {
  if (!existing) return undefined;
  const byId = new Map(claimantLosses.map((c) => [c.claimantId, c]));

  const rescaleGroup = (
    group: TrafficDeathGarameResponsibilityGroup | null
  ): TrafficDeathGarameResponsibilityGroup | null => {
    if (!group) return null;
    const personLimit = group.personLimit;
    // Hesap mevcut share sırasıyla yapılır; kuruş kalanı değişmesin.
    // Sıralama en sonda claimantLosses referansına göre uygulanır.
    const participants = group.shares.map((row) => {
      const live = byId.get(row.claimantId);
      return {
        ...row,
        remainingLoss: roundMoney(live?.lossAfterInsurancePayments ?? row.remainingLoss),
        claimantName: live?.claimantName ?? row.claimantName,
        relationLabel: live?.relationLabel ?? row.relationLabel,
        claimantStatus: live?.claimantStatus ?? row.claimantStatus,
      };
    });
    const totalRemainingLoss = roundMoney(
      participants.reduce((s, row) => s + row.remainingLoss, 0)
    );
    const rawShares = participants.map((row) => {
      const garameRatio =
        totalRemainingLoss > 0 && Number.isFinite(row.remainingLoss / totalRemainingLoss)
          ? row.remainingLoss / totalRemainingLoss
          : 0;
      const safeRatio = Number.isFinite(garameRatio) ? garameRatio : 0;
      return {
        ...row,
        garameRatio: safeRatio,
        personLimit,
        responsibilityShare: roundMoney(safeRatio * personLimit),
      };
    });
    return {
      totalRemainingLoss,
      personLimit,
      shares: orderSharesByClaimantLosses(
        adjustShareRemainder(rawShares, personLimit, totalRemainingLoss),
        claimantLosses
      ),
    };
  };

  return {
    zmts: rescaleGroup(existing.zmts),
    casco: rescaleGroup(existing.casco),
  };
}
