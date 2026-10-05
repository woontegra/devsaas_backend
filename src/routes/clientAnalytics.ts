/**
 * Client analytics event ingest — yalnız allowlisted tipler, snapshot yok.
 */

import { Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { AnalyticsEventType } from "../services/analytics/eventTypes.js";
import { trackEvent } from "../services/analytics/trackEvent.js";

const ALLOWED = new Set<string>([
  AnalyticsEventType.STEP_OPENED,
  AnalyticsEventType.STEP_COMPLETED,
  AnalyticsEventType.STEP_VALIDATION_FAILED,
]);

export const clientAnalyticsRouter = Router();
clientAnalyticsRouter.use(authMiddleware);

clientAnalyticsRouter.post("/events", async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const type = String(body.type ?? "");
  if (!ALLOWED.has(type)) {
    res.status(400).json({ error: "Event type not allowed" });
    return;
  }
  const props: Record<string, unknown> = {};
  if (typeof body.calculationType === "string") props.calculationType = body.calculationType.slice(0, 64);
  if (typeof body.stepId === "string") props.stepId = body.stepId.slice(0, 64);
  if (typeof body.stepKey === "string") props.stepKey = body.stepKey.slice(0, 64);
  if (typeof body.failureCount === "number") props.failureCount = Math.min(100, Math.max(0, body.failureCount));

  // Fire-and-forget semantics for caller — await but never fail the client UX
  await trackEvent({
    type,
    userId,
    sessionId: authReq.user?.sid ?? null,
    calculationId: typeof body.calculationId === "string" ? body.calculationId : null,
    props,
  });
  res.json({ ok: true });
});
