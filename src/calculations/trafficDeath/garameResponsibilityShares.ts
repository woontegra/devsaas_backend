import type { DeathGarameSettings, TrafficDeathDraft } from "../types.js";
import { roundMoney } from "../trafficInjury/money.js";
import type {
  TrafficDeathClaimantLoss,
  TrafficDeathGarameResponsibilityGroup,
  TrafficDeathGarameResponsibilityShareRow,
  TrafficDeathGarameResponsibilityShares,
} from "./types.js";

type InsurerKind = "zmts" | "casco" | "work";

/**
 * Garame matrahı: kusur, yetiştirme gideri, evlenme ihtimali ve SGK peşin sermaye değeri
 * düşüldükten sonraki, sigorta ödemelerinden önceki tazminat.
 */
export function garameBase(c: TrafficDeathClaimantLoss): number {
  return roundMoney(
    c.lossAfterCapitalValue ??
      c.lossAfterEducationExpense ??
      c.lossAfterMarriageProbability ??
      c.lossAfterDeceasedFault ??
      0
  );
}

function paidFor(c: TrafficDeathClaimantLoss, kind: InsurerKind): number {
  return roundMoney(
    kind === "zmts"
      ? c.updatedZmtsPaymentAmount ?? 0
      : kind === "casco"
        ? c.updatedCascoPaymentAmount ?? 0
        : c.updatedWorkPaymentAmount ?? 0
  );
}

function settingsLimit(settings: DeathGarameSettings | undefined): number {
  const v = settings?.personLimit;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? roundMoney(v) : 0;
}

/** Sigorta şirketi davadaysa toplam limiti aşınca; değilse kullanıcı isterse. */
export function isGarameActive(
  settings: DeathGarameSettings | undefined,
  totalCompensation: number
): boolean {
  const limit = settingsLimit(settings);
  if (limit <= 0) return false;
  const insurerInCase = settings?.insurerInCase !== false;
  if (insurerInCase) return totalCompensation > limit;
  return settings?.forceGarame === true;
}

export function buildGarameGroup(
  claimants: TrafficDeathClaimantLoss[],
  settings: DeathGarameSettings | undefined,
  kind: InsurerKind
): TrafficDeathGarameResponsibilityGroup | null {
  const participants = claimants.filter((c) => c.claimantStatus !== "SYNTHETIC");
  const totalCompensation = roundMoney(participants.reduce((s, c) => s + garameBase(c), 0));
  if (participants.length === 0 || !isGarameActive(settings, totalCompensation)) return null;
  const personLimit = settingsLimit(settings);
  const limitExceeded = totalCompensation > personLimit;

  const shares: TrafficDeathGarameResponsibilityShareRow[] = participants.map((c) => {
    const compensation = garameBase(c);
    const ratio = totalCompensation > 0 ? compensation / totalCompensation : 0;
    const insurerShare = limitExceeded ? roundMoney(ratio * personLimit) : compensation;
    const paidAmount = paidFor(c, kind);
    return {
      claimantId: c.claimantId,
      claimantName: c.claimantName,
      relationLabel: c.relationLabel,
      claimantStatus: c.claimantStatus,
      compensation,
      garameRatio: Number.isFinite(ratio) ? ratio : 0,
      insurerShare,
      paidAmount,
      claimableFromInsurer: 0,
      responsibilityShare: insurerShare,
    };
  });

  // Kuruş farkı: paylar toplamı limite eşit olsun.
  if (limitExceeded && shares.length > 0) {
    const sum = roundMoney(shares.reduce((s, r) => s + r.insurerShare, 0));
    const drift = roundMoney(personLimit - sum);
    if (drift !== 0) {
      const last = shares[shares.length - 1]!;
      last.insurerShare = roundMoney(last.insurerShare + drift);
      last.responsibilityShare = last.insurerShare;
    }
  }
  for (const r of shares) {
    r.claimableFromInsurer = roundMoney(Math.max(0, r.insurerShare - r.paidAmount));
  }

  return {
    personLimit,
    totalCompensation,
    limitExceeded,
    insurerInCase: settings?.insurerInCase !== false,
    shares,
  };
}

export function computeGarameResponsibilityShares(
  claimantLosses: TrafficDeathClaimantLoss[],
  draft: Pick<TrafficDeathDraft, "zmtsGarame" | "cascoGarame" | "workGarame">
): TrafficDeathGarameResponsibilityShares {
  return {
    zmts: buildGarameGroup(claimantLosses, draft.zmtsGarame, "zmts"),
    casco: buildGarameGroup(claimantLosses, draft.cascoGarame, "casco"),
    work: buildGarameGroup(claimantLosses, draft.workGarame, "work"),
  };
}
