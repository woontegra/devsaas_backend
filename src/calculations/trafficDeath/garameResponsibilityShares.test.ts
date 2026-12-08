import { describe, expect, it } from "vitest";
import { buildGarameGroup, computeGarameResponsibilityShares } from "./garameResponsibilityShares.js";
import type { TrafficDeathClaimantLoss } from "./types.js";

function loss(
  id: string,
  relation: string,
  status: TrafficDeathClaimantLoss["claimantStatus"],
  compensation: number,
  zmtsPaid = 0
): TrafficDeathClaimantLoss {
  return {
    claimantId: id,
    claimantName: id,
    relationLabel: relation,
    claimantStatus: status,
    processedLoss: compensation,
    futureLoss: 0,
    totalLoss: compensation,
    lossAfterDeceasedFault: compensation,
    lossAfterMarriageProbability: compensation,
    updatedZmtsPaymentAmount: zmtsPaid,
    lossAfterInsurancePayments: Math.max(0, compensation - zmtsPaid),
  };
}

describe("garame (poliçe limitinin tazminat oranına göre paylaştırılması)", () => {
  // Örnek bilirkişi raporu: limit 290.000 TL, baba 139.038,23 TL, anne 268.055,17 TL.
  const claimants = [loss("baba", "Baba", "PLAINTIFF", 139_038.23), loss("anne", "Anne", "PLAINTIFF", 268_055.17)];

  it("limit aşılınca tazminat oranına göre paylaştırır", () => {
    const g = buildGarameGroup(claimants, { personLimit: 290_000 }, "zmts")!;
    expect(g.limitExceeded).toBe(true);
    expect(g.totalCompensation).toBe(407_093.4);
    expect(g.shares[0]!.insurerShare).toBe(99_046.28);
    expect(g.shares[1]!.insurerShare).toBe(190_953.72);
  });

  it("limit aşılmıyorsa ve sigorta davadaysa garame yapılmaz", () => {
    expect(buildGarameGroup(claimants, { personLimit: 500_000 }, "zmts")).toBeNull();
  });

  it("sigorta davada değilse yalnızca istenirse yapılır", () => {
    expect(buildGarameGroup(claimants, { personLimit: 290_000, insurerInCase: false }, "zmts")).toBeNull();
    expect(
      buildGarameGroup(claimants, { personLimit: 290_000, insurerInCase: false, forceGarame: true }, "zmts")
    ).not.toBeNull();
  });

  it("yapılmış ödeme kişinin payından düşülür, dava dışı kişi de paylaştırmaya girer", () => {
    const g = buildGarameGroup(
      [loss("baba", "Baba", "PLAINTIFF", 139_038.23, 52_400), loss("anne", "Anne", "OUT_OF_CASE", 268_055.17, 300_000)],
      { personLimit: 290_000 },
      "zmts"
    )!;
    expect(g.shares[0]!.claimableFromInsurer).toBe(46_646.28);
    expect(g.shares[1]!.claimableFromInsurer).toBe(0);
  });

  it("kasko ayarı yoksa kasko garamesi çıkmaz", () => {
    const r = computeGarameResponsibilityShares(claimants, { zmtsGarame: { personLimit: 290_000 } });
    expect(r.zmts).not.toBeNull();
    expect(r.casco).toBeNull();
  });
});
