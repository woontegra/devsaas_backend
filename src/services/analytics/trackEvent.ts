/**
 * Best-effort analytics — asla ana işlemi bozmaz.
 * props içinde PII / snapshot / sonuç tutmayın.
 */

import { prisma } from "../../prisma/index.js";
import type { AnalyticsEventTypeName } from "./eventTypes.js";

export type TrackEventInput = {
  type: AnalyticsEventTypeName | string;
  userId?: string | null;
  sessionId?: string | null;
  calculationId?: string | null;
  props?: Record<string, unknown> | null;
  occurredAt?: Date;
};

function sanitizeProps(props: Record<string, unknown> | null | undefined): Record<string, unknown> | undefined {
  if (!props) return undefined;
  const blocked = new Set([
    "password",
    "passwordHash",
    "token",
    "draft",
    "inputSnapshot",
    "inputSnapshotJson",
    "resultSnapshot",
    "resultSnapshotJson",
    "result",
    "tc",
    "tckn",
    "phone",
    "telefon",
    "address",
    "adres",
    "birthDate",
    "dogumTarihi",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (blocked.has(k)) continue;
    if (v == null) continue;
    if (typeof v === "object") {
      // Nested objects only if small primitives map
      try {
        const s = JSON.stringify(v);
        if (s.length > 2000) continue;
        out[k] = v;
      } catch {
        continue;
      }
    } else {
      out[k] = v;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export async function trackEvent(input: TrackEventInput): Promise<void> {
  try {
    await prisma.analyticsEvent.create({
      data: {
        type: input.type,
        userId: input.userId ?? null,
        sessionId: input.sessionId ?? null,
        calculationId: input.calculationId ?? null,
        occurredAt: input.occurredAt ?? new Date(),
        props: (sanitizeProps(input.props) as import("@prisma/client").Prisma.InputJsonValue) ?? undefined,
      },
    });
  } catch (err) {
    if ((process.env.NODE_ENV ?? "development") !== "production") {
      console.warn(
        "[analytics] trackEvent failed:",
        err instanceof Error ? err.message : err
      );
    }
  }
}

/** Fire-and-forget wrapper */
export function trackEventAsync(input: TrackEventInput): void {
  void trackEvent(input);
}
