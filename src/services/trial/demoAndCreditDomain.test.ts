import { describe, expect, it } from "vitest";
import {
  normalizeEmail,
  normalizeTrPhone,
  isValidEmail,
} from "./phoneNormalize.js";
import {
  TRIAL_DURATION_DAYS,
  TRIAL_INITIAL_CREDITS,
  computeTrialExpiresAt,
} from "./trialConfig.js";

/**
 * Demo domain kuralları — DB gerektirmeyen birim testler.
 */

function isPaidUnlimitedPlan(plan: string | null | undefined, isTrial: boolean): boolean {
  if (isTrial) return false;
  const p = (plan ?? "").toLowerCase();
  return p === "monthly" || p === "yearly" || p === "pro" || p === "admin";
}

describe("demo domain constants", () => {
  it("TRIAL = 7 gün + 10 kredi", () => {
    expect(TRIAL_DURATION_DAYS).toBe(7);
    expect(TRIAL_INITIAL_CREDITS).toBe(10);
  });

  it("expiresAt = startsAt + 7 gün", () => {
    const start = new Date("2026-10-01T12:00:00.000Z");
    const end = computeTrialExpiresAt(start);
    expect(end.toISOString()).toBe("2026-10-08T12:00:00.000Z");
  });
});

describe("email + phone duplicate keys", () => {
  it("email normalize: trim + lowercase", () => {
    expect(normalizeEmail("  A@Example.COM ")).toBe("a@example.com");
    expect(isValidEmail("a@example.com")).toBe(true);
  });

  it("phone formats collapse to same key", () => {
    const variants = [
      "0532 123 45 67",
      "5321234567",
      "+90 532 123 45 67",
      "0090 532 123 45 67",
      "+905321234567",
    ];
    const keys = variants.map(normalizeTrPhone);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBe("+905321234567");
  });
});

describe("paid plans skip trial credit", () => {
  it("MONTHLY / YEARLY unlimited when not trial", () => {
    expect(isPaidUnlimitedPlan("monthly", false)).toBe(true);
    expect(isPaidUnlimitedPlan("yearly", false)).toBe(true);
  });

  it("trial never treated as paid unlimited", () => {
    expect(isPaidUnlimitedPlan("monthly", true)).toBe(false);
  });
});

describe("fingerprint ledger simulation (idempotent per input)", () => {
  type Entry = { calcId: string; fp: string };

  function consume(params: {
    isTrial: boolean;
    expiresAt: Date;
    balance: number;
    ledger: Entry[];
    calcId: string;
    fp: string;
    now: Date;
  }): { balance: number; consumed: boolean; code?: string } {
    if (!params.isTrial) {
      return { balance: params.balance, consumed: false };
    }
    if (params.expiresAt.getTime() <= params.now.getTime()) {
      return { balance: params.balance, consumed: false, code: "TRIAL_EXPIRED" };
    }
    if (params.ledger.some((e) => e.calcId === params.calcId && e.fp === params.fp)) {
      return { balance: params.balance, consumed: false };
    }
    if (params.balance <= 0) {
      return { balance: params.balance, consumed: false, code: "TRIAL_CREDITS_EXHAUSTED" };
    }
    params.ledger.push({ calcId: params.calcId, fp: params.fp });
    return { balance: params.balance - 1, consumed: true };
  }

  const expires = computeTrialExpiresAt(new Date("2026-10-01T00:00:00.000Z"));
  const now = new Date("2026-10-03T00:00:00.000Z");

  it("same calcId + new fp → consume again", () => {
    const ledger: Entry[] = [];
    let bal = 10;
    bal = consume({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      calcId: "c1",
      fp: "fpA",
      now,
    }).balance;
    const r = consume({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      calcId: "c1",
      fp: "fpB",
      now,
    });
    expect(r).toEqual({ balance: 8, consumed: true });
  });

  it("same calcId + same fp → no consume", () => {
    const ledger: Entry[] = [{ calcId: "c1", fp: "fpA" }];
    const r = consume({
      isTrial: true,
      expiresAt: expires,
      balance: 9,
      ledger,
      calcId: "c1",
      fp: "fpA",
      now,
    });
    expect(r).toEqual({ balance: 9, consumed: false });
  });

  it("parallel same fp → only one consume", () => {
    const ledger: Entry[] = [];
    let bal = 10;
    const results = [1, 2].map(() => {
      const r = consume({
        isTrial: true,
        expiresAt: expires,
        balance: bal,
        ledger,
        calcId: "p1",
        fp: "same",
        now,
      });
      if (r.consumed) bal = r.balance;
      return r;
    });
    expect(results.filter((x) => x.consumed)).toHaveLength(1);
    expect(bal).toBe(9);
  });
});
