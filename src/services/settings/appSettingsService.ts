/**
 * AppSetting key/value — fiyat anketi feature flag vb.
 */

import { prisma } from "../../prisma/index.js";
import { DEFAULT_SALES_PAGE, normalizeSalesPage, type SalesPageContent } from "./salesPageContent.js";

export const PRICING_SURVEY_SETTING_KEY = "pricingSurvey";

export type PricingSurveyAudience = "TRIAL" | "ALL_NON_PAID" | "ALL";

export type PricingSurveySetting = {
  enabled: boolean;
  audience: PricingSurveyAudience;
};

const DEFAULT_SURVEY: PricingSurveySetting = {
  enabled: false,
  audience: "TRIAL",
};

export async function getPricingSurveySetting(): Promise<PricingSurveySetting> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: PRICING_SURVEY_SETTING_KEY },
    });
    if (!row || typeof row.valueJson !== "object" || row.valueJson === null) {
      return { ...DEFAULT_SURVEY };
    }
    const v = row.valueJson as Record<string, unknown>;
    const audience =
      v.audience === "ALL" || v.audience === "ALL_NON_PAID" || v.audience === "TRIAL"
        ? v.audience
        : "TRIAL";
    return {
      enabled: Boolean(v.enabled),
      audience,
    };
  } catch {
    return { ...DEFAULT_SURVEY };
  }
}

export const SALES_SETTING_KEY = "sales";

export type SalesSetting = {
  monthlyPriceTl: number;
  yearlyPriceTl: number;
  demoDurationDays: number;
  demoCredits: number;
  demoRequestsEnabled: boolean;
  purchaseEnabled: boolean;
  page: SalesPageContent;
};

export const DEFAULT_SALES_SETTING: SalesSetting = {
  monthlyPriceTl: 3000,
  yearlyPriceTl: 30000,
  demoDurationDays: 7,
  demoCredits: 10,
  demoRequestsEnabled: true,
  purchaseEnabled: false,
  page: DEFAULT_SALES_PAGE,
};

function intInRange(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

export function normalizeSalesSetting(raw: unknown): SalesSetting {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    monthlyPriceTl: intInRange(row.monthlyPriceTl, DEFAULT_SALES_SETTING.monthlyPriceTl, 1, 10_000_000),
    yearlyPriceTl: intInRange(row.yearlyPriceTl, DEFAULT_SALES_SETTING.yearlyPriceTl, 1, 10_000_000),
    demoDurationDays: intInRange(row.demoDurationDays, DEFAULT_SALES_SETTING.demoDurationDays, 1, 365),
    demoCredits: intInRange(row.demoCredits, DEFAULT_SALES_SETTING.demoCredits, 1, 1000),
    demoRequestsEnabled:
      row.demoRequestsEnabled === undefined ? true : Boolean(row.demoRequestsEnabled),
    purchaseEnabled: row.purchaseEnabled === undefined ? false : Boolean(row.purchaseEnabled),
    page: normalizeSalesPage(row.page),
  };
}

export async function getSalesSetting(): Promise<SalesSetting> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SALES_SETTING_KEY } });
    if (!row || typeof row.valueJson !== "object" || row.valueJson === null) {
      return normalizeSalesSetting(null);
    }
    return normalizeSalesSetting(row.valueJson);
  } catch {
    return normalizeSalesSetting(null);
  }
}

export async function setSalesSetting(next: Partial<SalesSetting>): Promise<SalesSetting> {
  const current = await getSalesSetting();
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    if (value !== undefined) patch[key] = value;
  }
  const merged = normalizeSalesSetting({ ...current, ...patch });
  await prisma.appSetting.upsert({
    where: { key: SALES_SETTING_KEY },
    create: { key: SALES_SETTING_KEY, valueJson: merged },
    update: { valueJson: merged },
  });
  return merged;
}

export async function setPricingSurveySetting(
  next: Partial<PricingSurveySetting>
): Promise<PricingSurveySetting> {
  const current = await getPricingSurveySetting();
  const merged: PricingSurveySetting = {
    enabled: next.enabled ?? current.enabled,
    audience: next.audience ?? current.audience,
  };
  await prisma.appSetting.upsert({
    where: { key: PRICING_SURVEY_SETTING_KEY },
    create: {
      key: PRICING_SURVEY_SETTING_KEY,
      valueJson: merged,
    },
    update: {
      valueJson: merged,
    },
  });
  return merged;
}
