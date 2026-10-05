import { describe, expect, it } from "vitest";
import { resolveIsAdmin, resolveCanSaveCalculation } from "./subscriptionAccessService.js";

describe("resolveIsAdmin", () => {
  it("accepts DB ADMIN role", () => {
    expect(resolveIsAdmin({ role: "ADMIN", email: "x@y.com" })).toBe(true);
  });

  it("accepts env admin email for USER role", () => {
    const prev = process.env.ADMIN_USER_EMAILS;
    process.env.ADMIN_USER_EMAILS = "admin@aktuerya.com, other@x.com";
    expect(resolveIsAdmin({ role: "USER", email: "Admin@Aktuerya.com" })).toBe(true);
    expect(resolveIsAdmin({ role: "USER", email: "nobody@aktuerya.com" })).toBe(false);
    process.env.ADMIN_USER_EMAILS = prev;
  });
});

describe("resolveCanSaveCalculation (unchanged rules)", () => {
  it("allows admin and development", () => {
    expect(
      resolveCanSaveCalculation({
        plan: "starter",
        subscriptionActive: false,
        isAdmin: true,
        isDevelopmentAccess: false,
      })
    ).toBe(true);
    expect(
      resolveCanSaveCalculation({
        plan: null,
        subscriptionActive: false,
        isAdmin: false,
        isDevelopmentAccess: true,
      })
    ).toBe(true);
  });
});
