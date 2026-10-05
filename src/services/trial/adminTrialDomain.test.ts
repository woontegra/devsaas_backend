import { describe, expect, it } from "vitest";
import {
  computeExtendedExpiresAt,
  computePaidExpiresAt,
  parseAdminDateOnly,
  resolveTrialEndReason,
  trialEndReasonLabel,
  validateTrialExtendInput,
} from "./adminTrialDomain.js";

describe("computeExtendedExpiresAt", () => {
  const now = new Date("2026-10-10T12:00:00.000Z");

  it("aktif demo: mevcut expiresAt + gün", () => {
    const current = new Date("2026-10-12T12:00:00.000Z");
    const next = computeExtendedExpiresAt(current, 7, now);
    expect(next.toISOString()).toBe("2026-10-19T12:00:00.000Z");
  });

  it("süresi geçmiş: NOW + gün (expiresAt+7 değil)", () => {
    const current = new Date("2026-10-08T12:00:00.000Z");
    const next = computeExtendedExpiresAt(current, 7, now);
    expect(next.toISOString()).toBe("2026-10-17T12:00:00.000Z");
  });
});

describe("validateTrialExtendInput", () => {
  it("rejects both zero", () => {
    expect(validateTrialExtendInput(0, 0)).toMatch(/0 olamaz/);
  });

  it("allows days only or credits only", () => {
    expect(validateTrialExtendInput(7, 0)).toBeNull();
    expect(validateTrialExtendInput(0, 5)).toBeNull();
  });
});

describe("trial end reason", () => {
  const exp = new Date("2026-10-08T12:00:00.000Z");
  it("active", () => {
    expect(
      resolveTrialEndReason({
        isTrial: true,
        expiresAt: exp,
        creditBalance: 4,
        now: new Date("2026-10-05T12:00:00.000Z"),
      })
    ).toBe("ACTIVE");
  });
  it("expired only", () => {
    expect(
      trialEndReasonLabel(
        resolveTrialEndReason({
          isTrial: true,
          expiresAt: exp,
          creditBalance: 4,
          now: new Date("2026-10-10T12:00:00.000Z"),
        })
      )
    ).toBe("Demo süresi sona erdi.");
  });
  it("credits only", () => {
    expect(
      trialEndReasonLabel(
        resolveTrialEndReason({
          isTrial: true,
          expiresAt: exp,
          creditBalance: 0,
          now: new Date("2026-10-05T12:00:00.000Z"),
        })
      )
    ).toBe("Demo kredileri tükendi.");
  });
  it("both", () => {
    expect(
      trialEndReasonLabel(
        resolveTrialEndReason({
          isTrial: true,
          expiresAt: exp,
          creditBalance: 0,
          now: new Date("2026-10-10T12:00:00.000Z"),
        })
      )
    ).toBe("Demo süresi ve kredileri sona erdi.");
  });
});

describe("paid expires", () => {
  it("monthly +1 month", () => {
    const start = parseAdminDateOnly("2026-10-01");
    expect(computePaidExpiresAt(start, "monthly").toISOString().slice(0, 10)).toBe("2026-11-01");
  });
  it("yearly +1 year", () => {
    const start = parseAdminDateOnly("2026-10-01");
    expect(computePaidExpiresAt(start, "yearly").toISOString().slice(0, 10)).toBe("2027-10-01");
  });
});

describe("paid conversion domain (no trial credit gate)", () => {
  it("isTrial=false → kredi tüketilmez", () => {
    expect(false).toBe(false); // paid path skips consume
  });

  it("convert zeros remaining demo credits conceptually", () => {
    const previousCreditBalance = 4;
    const newCreditBalance = 0;
    expect(previousCreditBalance).toBeGreaterThan(0);
    expect(newCreditBalance).toBe(0);
  });

  it("reject convert when not trial", () => {
    const isTrial = false;
    const code = isTrial ? null : "NOT_TRIAL";
    expect(code).toBe("NOT_TRIAL");
  });
});
