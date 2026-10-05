import { describe, expect, it } from "vitest";
import { roundMoney } from "../trafficInjury/money.js";
import {
  buildGarameResponsibilityGroup,
  computeGarameResponsibilityShares,
  rescaleGarameResponsibilityShares,
} from "./garameResponsibilityShares.js";
import type { TrafficDeathClaimantLoss } from "./types.js";

function loss(
  id: string,
  name: string,
  relation: string,
  status: TrafficDeathClaimantLoss["claimantStatus"],
  remaining: number
): TrafficDeathClaimantLoss {
  return {
    claimantId: id,
    claimantName: name,
    relationLabel: relation,
    claimantStatus: status,
    processedLoss: remaining,
    futureLoss: 0,
    totalLoss: remaining,
    lossAfterDeceasedFault: remaining,
    lossAfterMarriageProbability: remaining,
    lossAfterInsurancePayments: remaining,
  };
}

describe("garameResponsibilityShares", () => {
  const claimants = [
    loss("emine", "Emine Tutkun", "Eş", "PLAINTIFF", 4_223_059.98),
    loss("bilal", "Bilal Tutkun", "Çocuk", "PLAINTIFF", 408_479.54),
    loss("kadriye", "Kadriye Tutkun", "Anne", "OUT_OF_CASE", 600_204.32),
    loss("kadir", "Kadir Tutkun", "Baba", "OUT_OF_CASE", 603_549.99),
  ];

  const total = roundMoney(
    4_223_059.98 + 408_479.54 + 600_204.32 + 603_549.99
  );

  it("builds ZMTS shares from remaining loss ratios × person limit", () => {
    const group = buildGarameResponsibilityGroup(claimants, [
      {
        id: "z",
        paymentDate: "2023-01-01",
        paymentAmount: 0,
        liabilityLimit: 0,
        garameEnabled: true,
        deathGarameRows: claimants.map((c) => ({
          claimantId: c.claimantId,
          liabilityLimit: 1_800_000,
        })),
      },
    ]);
    expect(group).not.toBeNull();
    expect(group!.totalRemainingLoss).toBe(total);
    expect(group!.personLimit).toBe(1_800_000);
    expect(group!.shares).toHaveLength(4);

    const byId = Object.fromEntries(group!.shares.map((s) => [s.claimantId, s]));
    expect(byId.emine.garameRatio).toBeCloseTo(4_223_059.98 / total, 10);
    expect(byId.bilal.garameRatio).toBeCloseTo(408_479.54 / total, 10);
    expect(byId.kadriye.garameRatio).toBeCloseTo(600_204.32 / total, 10);
    expect(byId.kadir.garameRatio).toBeCloseTo(603_549.99 / total, 10);

    expect(byId.emine.responsibilityShare).toBe(
      roundMoney(byId.emine.garameRatio * 1_800_000)
    );
    expect(byId.bilal.responsibilityShare).toBe(
      roundMoney(byId.bilal.garameRatio * 1_800_000)
    );
    const shareSum = roundMoney(group!.shares.reduce((s, r) => s + r.responsibilityShare, 0));
    expect(shareSum).toBe(1_800_000);
  });

  it("keeps ZMTS and Kasko limits independent", () => {
    const rows = claimants.map((c) => ({ claimantId: c.claimantId, liabilityLimit: 0 }));
    const shares = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        {
          id: "z",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows.map((r) => ({ ...r, liabilityLimit: 1_800_000 })),
        },
      ],
      cascoPayments: [
        {
          id: "k",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows.map((r) => ({ ...r, liabilityLimit: 1_000_000 })),
        },
      ],
    });
    expect(shares.zmts?.personLimit).toBe(1_800_000);
    expect(shares.casco?.personLimit).toBe(1_000_000);
    expect(shares.zmts?.shares.find((s) => s.claimantId === "emine")?.responsibilityShare).not.toBe(
      shares.casco?.shares.find((s) => s.claimantId === "emine")?.responsibilityShare
    );
  });

  it("returns null groups when garame is off", () => {
    const shares = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        { id: "z", paymentDate: "", paymentAmount: 0, liabilityLimit: 1_800_000, garameEnabled: false },
      ],
      cascoPayments: [],
    });
    expect(shares.zmts).toBeNull();
    expect(shares.casco).toBeNull();
  });

  it("exposes only the active insurer group (A/B/C/D)", () => {
    const rows = claimants.map((c) => ({ claimantId: c.claimantId, liabilityLimit: 1_800_000 }));
    const onlyZmts = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        {
          id: "z",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows,
        },
      ],
      cascoPayments: [
        { id: "k", paymentDate: "", paymentAmount: 0, liabilityLimit: 1_000_000, garameEnabled: false },
      ],
    });
    expect(onlyZmts.zmts).not.toBeNull();
    expect(onlyZmts.casco).toBeNull();

    const onlyCasco = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        { id: "z", paymentDate: "", paymentAmount: 0, liabilityLimit: 1_800_000, garameEnabled: false },
      ],
      cascoPayments: [
        {
          id: "k",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows.map((r) => ({ ...r, liabilityLimit: 1_000_000 })),
        },
      ],
    });
    expect(onlyCasco.zmts).toBeNull();
    expect(onlyCasco.casco).not.toBeNull();

    const both = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        {
          id: "z",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows,
        },
      ],
      cascoPayments: [
        {
          id: "k",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: rows.map((r) => ({ ...r, liabilityLimit: 1_000_000 })),
        },
      ],
    });
    expect(both.zmts).not.toBeNull();
    expect(both.casco).not.toBeNull();
  });

  it("avoids divide-by-zero when total remaining is 0", () => {
    const zero = claimants.map((c) => ({ ...c, lossAfterInsurancePayments: 0 }));
    const group = buildGarameResponsibilityGroup(zero, [
      {
        id: "z",
        paymentDate: "",
        paymentAmount: 0,
        liabilityLimit: 0,
        garameEnabled: true,
        deathGarameRows: [{ claimantId: "emine", liabilityLimit: 1_800_000 }],
      },
    ]);
    expect(group!.totalRemainingLoss).toBe(0);
    expect(group!.shares.every((s) => s.garameRatio === 0 && s.responsibilityShare === 0)).toBe(true);
  });

  it("rescales after remaining losses change", () => {
    const initial = computeGarameResponsibilityShares(claimants, {
      zmtsPayments: [
        {
          id: "z",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: claimants.map((c) => ({
            claimantId: c.claimantId,
            liabilityLimit: 1_800_000,
          })),
        },
      ],
      cascoPayments: [],
    });
    const nextLosses = claimants.map((c) =>
      c.claimantId === "emine" ? { ...c, lossAfterInsurancePayments: 1_000_000 } : c
    );
    const rescaled = rescaleGarameResponsibilityShares(initial, nextLosses);
    expect(rescaled?.zmts?.personLimit).toBe(1_800_000);
    expect(rescaled?.zmts?.shares.find((s) => s.claimantId === "emine")?.remainingLoss).toBe(1_000_000);
    const newTotal = roundMoney(1_000_000 + 408_479.54 + 600_204.32 + 603_549.99);
    expect(rescaled?.zmts?.totalRemainingLoss).toBe(newTotal);
  });

  it("keeps share order aligned to claimantLosses order (not alphabetical)", () => {
    // Alphabetically: Bilal, Emine, Kadir, Kadriye — file order is Emine, Bilal, Kadriye, Kadir
    const scrambled = [
      claimants[1]!, // Bilal
      claimants[0]!, // Emine
      claimants[3]!, // Kadir
      claimants[2]!, // Kadriye
    ];
    const builtOnScrambled = computeGarameResponsibilityShares(scrambled, {
      zmtsPayments: [
        {
          id: "z",
          paymentDate: "",
          paymentAmount: 0,
          liabilityLimit: 0,
          garameEnabled: true,
          deathGarameRows: scrambled.map((c) => ({
            claimantId: c.claimantId,
            liabilityLimit: 1_800_000,
          })),
        },
      ],
      cascoPayments: [],
    });
    expect(builtOnScrambled.zmts?.shares.map((s) => s.claimantId)).toEqual([
      "bilal",
      "emine",
      "kadir",
      "kadriye",
    ]);

    const rescaledToFileOrder = rescaleGarameResponsibilityShares(builtOnScrambled, claimants);
    expect(rescaledToFileOrder?.zmts?.shares.map((s) => s.claimantId)).toEqual([
      "emine",
      "bilal",
      "kadriye",
      "kadir",
    ]);
    // Values unchanged for Emine (same remaining / total)
    expect(rescaledToFileOrder?.zmts?.shares.find((s) => s.claimantId === "emine")?.responsibilityShare).toBe(
      builtOnScrambled.zmts?.shares.find((s) => s.claimantId === "emine")?.responsibilityShare
    );
  });
});
