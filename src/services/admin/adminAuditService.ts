/**
 * Admin audit — kritik yönetim işlemleri.
 * Hassas payload (parola, snapshot) yazılmaz.
 */

import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";

export type AdminAuditInput = {
  adminUserId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
  sessionId?: string | null;
};

export async function writeAdminAudit(input: AdminAuditInput): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: input.adminUserId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        metadata: (input.metadata as import("@prisma/client").Prisma.InputJsonValue) ?? undefined,
      },
    });
  } catch (err) {
    if ((process.env.NODE_ENV ?? "development") !== "production") {
      console.warn("[audit] write failed:", err instanceof Error ? err.message : err);
    }
  }

  trackEventAsync({
    type: AnalyticsEventType.ADMIN_ACTION,
    userId: input.adminUserId,
    sessionId: input.sessionId,
    props: {
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? undefined,
    },
  });
}
