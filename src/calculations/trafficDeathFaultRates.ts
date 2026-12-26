import type { TrafficDeathDraft, TrafficDeathResponsibleParty, TrafficDeathResponsibleType } from "./types.js";

export interface ResolvedClaimantOwnFault {
  claimantId: string;
  claimantName: string;
  rate: number;
  applyToAll: boolean;
}

/** Kazada kusurlu hak sahibi: seçili kişi hak sahipleri listesinde varsa ve oran 0'dan büyükse döner. */
export function resolveClaimantOwnFault(draft: TrafficDeathDraft): ResolvedClaimantOwnFault | null {
  const raw = draft.claimantOwnFault;
  if (!raw || typeof raw !== "object") return null;
  const rate = Number(raw.rate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const ben = (draft.beneficiaries ?? []).find((b) => b.id === raw.claimantId);
  if (!ben) return null;
  return {
    claimantId: ben.id,
    claimantName: ben.fullName?.trim() || "Hak sahibi",
    rate: Math.min(100, rate),
    applyToAll: raw.applyToAll === true,
  };
}

export const TRAFFIC_DEATH_RESPONSIBLE_TYPES: TrafficDeathResponsibleType[] = [
  "INDIVIDUAL_DRIVER",
  "INDIVIDUAL_VEHICLE_OWNER",
  "CORPORATE_VEHICLE_OWNER",
  "EMPLOYER",
  "SUBCONTRACTOR",
  "EMPLOYER_REPRESENTATIVE",
];

export function isTrafficDeathResponsibleType(value: string): value is TrafficDeathResponsibleType {
  return (TRAFFIC_DEATH_RESPONSIBLE_TYPES as string[]).includes(value);
}

/** Birden fazla satır girilebilen türler: şoför, araç sahipleri, alt işveren / taşeron, işveren yetkilisi / diğer. */
export const MULTI_RESPONSIBLE_TYPES: ReadonlySet<string> = new Set([
  "INDIVIDUAL_DRIVER",
  "INDIVIDUAL_VEHICLE_OWNER",
  "CORPORATE_VEHICLE_OWNER",
  "SUBCONTRACTOR",
  "EMPLOYER_REPRESENTATIVE",
]);

export function coerceResponsibleParties(raw: unknown): TrafficDeathResponsibleParty[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<TrafficDeathResponsibleType>();
  const ids = new Set<string>();
  const out: TrafficDeathResponsibleParty[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const item = row as Partial<TrafficDeathResponsibleParty>;
    if (!item.type || !isTrafficDeathResponsibleType(item.type)) continue;
    if (!MULTI_RESPONSIBLE_TYPES.has(item.type) && seen.has(item.type)) continue;
    seen.add(item.type);
    const faultRatio = typeof item.faultRatio === "number" && !Number.isNaN(item.faultRatio) ? item.faultRatio : 0;
    let id = typeof item.id === "string" && item.id ? item.id : `resp-${item.type}`;
    if (ids.has(id)) id = `${id}-${out.length}`;
    ids.add(id);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : undefined;
    out.push({ id, type: item.type, faultRatio, ...(name ? { name } : {}) });
  }
  return out;
}

/**
 * Sorumlu tarafın görünen adı: yazılan ad, yoksa tür adı. Aynı türden birden fazla adsız satır varsa sıra no eklenir.
 */
export function responsiblePartyLabel(
  party: Pick<TrafficDeathResponsibleParty, "id" | "type" | "name">,
  all: Pick<TrafficDeathResponsibleParty, "id" | "type">[],
  labels: Record<string, string>
): string {
  const base = labels[party.type] ?? party.type;
  const name = party.name?.trim();
  if (name) return MULTI_RESPONSIBLE_TYPES.has(party.type) ? `${name} – ${base}` : name;
  const same = all.filter((p) => p.type === party.type);
  if (same.length <= 1) return base;
  return `${base} ${same.findIndex((p) => p.id === party.id) + 1}`;
}

export function trafficDeathFaultSum(
  deceasedFaultRate: number | undefined,
  parties: TrafficDeathResponsibleParty[] | undefined,
  externalFaultRate: number | undefined,
  claimantOwnFaultRate?: number
): number {
  const partyTotal = (parties ?? []).reduce((sum, p) => sum + (Number(p.faultRatio) || 0), 0);
  return (Number(deceasedFaultRate) || 0) + partyTotal + (Number(externalFaultRate) || 0) + (Number(claimantOwnFaultRate) || 0);
}

export function isTrafficDeathFaultSumComplete(sum: number): boolean {
  return Math.abs(sum - 100) <= 0.01;
}
