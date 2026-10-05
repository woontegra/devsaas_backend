import { describe, expect, it, vi, beforeEach } from "vitest";
import { TRIAL_DURATION_DAYS, TRIAL_INITIAL_CREDITS } from "./trialConfig.js";

/**
 * Entitlement kuralları — saf fonksiyon testleri (DB yok).
 */
function trialActive(params: {
  isTrial: boolean;
  expiresAt: Date;
  creditBalance: number;
  now?: Date;
}): { active: boolean; reason: string | null } {
  if (!params.isTrial) return { active: false, reason: null };
  const now = params.now ?? new Date();
  if (params.expiresAt.getTime() <= now.getTime()) return { active: false, reason: "TRIAL_EXPIRED" };
  if (params.creditBalance <= 0) return { active: false, reason: "TRIAL_CREDITS_EXHAUSTED" };
  return { active: true, reason: null };
}

describe("trial entitlement rules", () => {
  const start = new Date("2026-10-01T00:00:00.000Z");
  const end = new Date(start.getTime() + TRIAL_DURATION_DAYS * 86400000);

  it("active when time and credits ok", () => {
    expect(
      trialActive({
        isTrial: true,
        expiresAt: end,
        creditBalance: TRIAL_INITIAL_CREDITS,
        now: new Date("2026-10-03T00:00:00.000Z"),
      })
    ).toEqual({ active: true, reason: null });
  });

  it("expired even if credits remain", () => {
    expect(
      trialActive({
        isTrial: true,
        expiresAt: end,
        creditBalance: 6,
        now: new Date("2026-10-09T00:00:00.000Z"),
      }).reason
    ).toBe("TRIAL_EXPIRED");
  });

  it("credits exhausted even if time remains", () => {
    expect(
      trialActive({
        isTrial: true,
        expiresAt: end,
        creditBalance: 0,
        now: new Date("2026-10-03T00:00:00.000Z"),
      }).reason
    ).toBe("TRIAL_CREDITS_EXHAUSTED");
  });

  it("non-trial not gated by this helper", () => {
    expect(
      trialActive({
        isTrial: false,
        expiresAt: end,
        creditBalance: 0,
      })
    ).toEqual({ active: false, reason: null });
  });
});

describe("credit consumption idempotency concept", () => {
  it("same calculation only consumes once", () => {
    const consumed = new Set<string>();
    const consume = (calcId: string, balance: number) => {
      if (consumed.has(calcId)) return balance;
      if (balance <= 0) throw new Error("EXHAUSTED");
      consumed.add(calcId);
      return balance - 1;
    };
    let bal = 10;
    bal = consume("a", bal);
    bal = consume("a", bal);
    bal = consume("b", bal);
    expect(bal).toBe(8);
    expect(consumed.size).toBe(2);
  });
});
