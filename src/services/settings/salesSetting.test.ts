import { describe, expect, it } from "vitest";
import { normalizeSalesSetting } from "./appSettingsService.js";

describe("sales settings", () => {
  it("uses the published package when nothing is stored", () => {
    const setting = normalizeSalesSetting(null);
    expect(setting.monthlyPriceTl).toBe(3000);
    expect(setting.yearlyPriceTl).toBe(30000);
    expect(setting.demoDurationDays).toBe(7);
    expect(setting.demoCredits).toBe(10);
    expect(setting.demoRequestsEnabled).toBe(true);
    expect(setting.purchaseEnabled).toBe(false);
    expect(setting.page.heroTitle).toBe("Aktüerya Hesaplama");
    expect(setting.page.sections.modules).toBe(true);
    expect(setting.page.gallery).toHaveLength(3);
  });

  it("keeps a closed demo form and an open purchase flag", () => {
    const setting = normalizeSalesSetting({
      monthlyPriceTl: 4500,
      yearlyPriceTl: "42000",
      demoDurationDays: 14,
      demoCredits: 20,
      demoRequestsEnabled: false,
      purchaseEnabled: true,
      page: { heroHeadline: "Yeni başlık", logoUrl: "javascript:alert(1)" },
    });
    expect(setting.monthlyPriceTl).toBe(4500);
    expect(setting.yearlyPriceTl).toBe(42000);
    expect(setting.demoDurationDays).toBe(14);
    expect(setting.demoCredits).toBe(20);
    expect(setting.demoRequestsEnabled).toBe(false);
    expect(setting.purchaseEnabled).toBe(true);
    expect(setting.page.heroHeadline).toBe("Yeni başlık");
    expect(setting.page.logoUrl).toBe("");
  });
});
