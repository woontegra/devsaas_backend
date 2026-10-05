import { describe, expect, it } from "vitest";
import { normalizeTrPhone, normalizeEmail, PhoneNormalizeError } from "./phoneNormalize.js";
import { TRIAL_DURATION_DAYS, TRIAL_INITIAL_CREDITS, computeTrialExpiresAt } from "./trialConfig.js";

describe("phoneNormalize", () => {
  it("normalizes common TR formats to same value", () => {
    const expected = "+905321234567";
    expect(normalizeTrPhone("0532 123 45 67")).toBe(expected);
    expect(normalizeTrPhone("5321234567")).toBe(expected);
    expect(normalizeTrPhone("+90 532 123 45 67")).toBe(expected);
    expect(normalizeTrPhone("0090 532 123 45 67")).toBe(expected);
    expect(normalizeTrPhone("+905321234567")).toBe(expected);
  });

  it("rejects invalid", () => {
    expect(() => normalizeTrPhone("123")).toThrow(PhoneNormalizeError);
  });

  it("normalizes email", () => {
    expect(normalizeEmail("  A@Example.COM ")).toBe("a@example.com");
  });
});

describe("trialConfig", () => {
  it("is 7 days and 10 credits", () => {
    expect(TRIAL_DURATION_DAYS).toBe(7);
    expect(TRIAL_INITIAL_CREDITS).toBe(10);
  });

  it("computeTrialExpiresAt adds 7 days", () => {
    const start = new Date("2026-10-01T00:00:00.000Z");
    const end = computeTrialExpiresAt(start);
    expect(end.toISOString().slice(0, 10)).toBe("2026-10-08");
  });
});
