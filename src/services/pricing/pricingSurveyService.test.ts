import { describe, expect, it } from "vitest";
import {
  resolvePricingSurveyReason,
  validateSurveyPrices,
} from "./pricingSurveyService.js";
import { matchesAudience } from "./pricingSurveyAudience.js";

describe("pricing survey eligibility reasons", () => {
  it("1) flag kapalı → SURVEY_DISABLED", () => {
    expect(
      resolvePricingSurveyReason({
        enabled: false,
        alreadySubmitted: false,
        audienceOk: true,
        completedCalculationCount: 2,
      })
    ).toBe("SURVEY_DISABLED");
  });

  it("2) tamamlanmış hesap yok → NO_COMPLETED_CALCULATION", () => {
    expect(
      resolvePricingSurveyReason({
        enabled: true,
        alreadySubmitted: false,
        audienceOk: true,
        completedCalculationCount: 0,
      })
    ).toBe("NO_COMPLETED_CALCULATION");
  });

  it("3) eligible when enabled + completed + audience + not submitted", () => {
    expect(
      resolvePricingSurveyReason({
        enabled: true,
        alreadySubmitted: false,
        audienceOk: true,
        completedCalculationCount: 1,
      })
    ).toBeNull();
  });

  it("8/9/10) already responded → ALREADY_RESPONDED (flag reopen dahil)", () => {
    expect(
      resolvePricingSurveyReason({
        enabled: true,
        alreadySubmitted: true,
        audienceOk: true,
        completedCalculationCount: 5,
      })
    ).toBe("ALREADY_RESPONDED");
  });

  it("not in audience", () => {
    expect(
      resolvePricingSurveyReason({
        enabled: true,
        alreadySubmitted: false,
        audienceOk: false,
        completedCalculationCount: 1,
      })
    ).toBe("NOT_IN_AUDIENCE");
  });
});

describe("pricing survey price validation", () => {
  it("5) 0 ve negatif reddedilir", () => {
    expect(validateSurveyPrices(0, 1000).ok).toBe(false);
    expect(validateSurveyPrices(1000, 0).ok).toBe(false);
    expect(validateSurveyPrices(-1, 1000).code).toBe("INVALID_MONTHLY");
  });

  it("5) pozitif tam sayılar kabul", () => {
    expect(validateSurveyPrices(2000, 20000)).toEqual({
      ok: true,
      monthly: 2000,
      yearly: 20000,
    });
  });

  it("floor + NaN", () => {
    expect(validateSurveyPrices(1999.9, 20000.2)).toEqual({
      ok: true,
      monthly: 1999,
      yearly: 20000,
    });
    expect(validateSurveyPrices("abc", 100).ok).toBe(false);
  });
});

describe("pricing survey audience (admin excluded)", () => {
  it("admin never in audience", () => {
    expect(
      matchesAudience("ALL", {
        isTrial: true,
        plan: "credit",
        isAdmin: true,
        role: "ADMIN",
      })
    ).toBe(false);
  });

  it("TRIAL audience matches trial users", () => {
    expect(
      matchesAudience("TRIAL", {
        isTrial: true,
        plan: "credit",
        isAdmin: false,
        role: "USER",
      })
    ).toBe(true);
  });
});
