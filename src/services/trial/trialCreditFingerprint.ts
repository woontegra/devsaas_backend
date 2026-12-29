/**
 * Demo kredi inputFingerprint — backend-only, istemciye güvenilmez.
 * Hesaplamaya gönderilen gerçek input'un canonical SHA-256 özeti.
 */

import { createHash } from "node:crypto";
import type { CalculationDraft, CalculationType } from "../../calculations/types.js";
import { canonicalJsonStringify } from "../../calculations/hash/canonicalJson.js";

/**
 * Kullanıcı hiçbir şey değiştirmeden fingerprint'i oynatacak teknik alanlar.
 * - id / claimantId / defendantId / beneficiaryId: istemci ürettiği liste anahtarları
 * - schemaVersion: kod sürümü; kullanıcı verisi değil
 */
const STRIP_KEYS = new Set([
  "id",
  "schemaVersion",
  "claimantId",
  "defendantId",
  "beneficiaryId",
]);

function normalizeLeaf(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") {
    const t = value.trim();
    return t.length === 0 ? null : t;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Math.round(value * 1e6) / 1e6;
  }
  if (typeof value === "boolean") return value;
  return value;
}

/** Derin strip + normalize — object key sırası canonicalJson ile sabitlenir */
export function stripTechnicalFieldsForTrialFingerprint(value: unknown): unknown {
  const leaf = normalizeLeaf(value);
  if (leaf === undefined) return undefined;
  if (leaf === null || typeof leaf !== "object") return leaf;
  if (Array.isArray(leaf)) {
    return leaf.map((item) => stripTechnicalFieldsForTrialFingerprint(item));
  }
  const obj = leaf as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (STRIP_KEYS.has(key)) continue;
    const v = stripTechnicalFieldsForTrialFingerprint(obj[key]);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

export function normalizeTrialCreditInput(draft: CalculationDraft): Record<string, unknown> {
  const stripped = stripTechnicalFieldsForTrialFingerprint(draft) as Record<string, unknown>;
  return {
    calculationType: draft.calculationType,
    ...stripped,
  };
}

/** Deterministik fingerprint (64 hex). Frontend gönderimine güvenilmez. */
export function hashTrialCreditInput(draft: CalculationDraft): string {
  const normalized = normalizeTrialCreditInput(draft);
  const json = canonicalJsonStringify(normalized);
  return createHash("sha256").update(json, "utf8").digest("hex");
}

export function isSupportedTrialFingerprintType(type: string): type is CalculationType {
  return (
    type === "TRAFFIC_INJURY" ||
    type === "TRAFFIC_DEATH" ||
    type === "WORK_INJURY" ||
    type === "WORK_DEATH" ||
    type === "SGK_RECOURSE_INJURY" ||
    type === "SGK_RECOURSE_DEATH" ||
    type === "GUARANTEE_FUND_INJURY" ||
    type === "GUARANTEE_FUND_DEATH" ||
    type === "GUARANTEE_RECOURSE_INJURY" || type === "MALPRACTICE_INJURY" ||
    type === "GUARANTEE_RECOURSE_DEATH" || type === "MALPRACTICE_DEATH"
  );
}
