import { describe, expect, it } from "vitest";
import { matchesAudience } from "./pricingSurveyAudience.js";

describe("pricing survey audience", () => {
  it("excludes admins", () => {
    expect(
      matchesAudience("ALL", { isTrial: true, plan: "monthly", isAdmin: true, role: "ADMIN" })
    ).toBe(false);
  });

  it("TRIAL only when isTrial", () => {
    expect(
      matchesAudience("TRIAL", { isTrial: true, plan: "monthly", isAdmin: false, role: "USER" })
    ).toBe(true);
    expect(
      matchesAudience("TRIAL", { isTrial: false, plan: "monthly", isAdmin: false, role: "USER" })
    ).toBe(false);
  });

  it("ALL_NON_PAID excludes paid plans", () => {
    expect(
      matchesAudience("ALL_NON_PAID", {
        isTrial: false,
        plan: "monthly",
        isAdmin: false,
        role: "USER",
      })
    ).toBe(false);
    expect(
      matchesAudience("ALL_NON_PAID", {
        isTrial: false,
        plan: "starter",
        isAdmin: false,
        role: "USER",
      })
    ).toBe(true);
  });
});
