/**
 * Kullanıcı fiyat anketi API — auth gerekli.
 */

import { Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import {
  getPricingSurveyStatusForUser,
  markPricingSurveyDismissed,
  markPricingSurveyShown,
  submitPricingSurvey,
  type PurchaseIntent,
} from "../services/pricing/pricingSurveyService.js";

export const pricingSurveyRouter = Router();

pricingSurveyRouter.use(authMiddleware);

pricingSurveyRouter.get("/status", async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const status = await getPricingSurveyStatusForUser(userId);
    res.json(status);
  } catch {
    res.status(500).json({ error: "Survey status failed" });
  }
});

pricingSurveyRouter.post("/shown", async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    await markPricingSurveyShown(userId, authReq.user?.sid);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Survey shown track failed" });
  }
});

pricingSurveyRouter.post("/dismissed", async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    await markPricingSurveyDismissed(userId, authReq.user?.sid);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Survey dismiss track failed" });
  }
});

pricingSurveyRouter.post("/submit", async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    // userId body'den alınmaz — yalnız auth context
    const item = await submitPricingSurvey(
      userId,
      {
        monthlyPriceSuggested: Number(body.monthlyPriceSuggested),
        yearlyPriceSuggested: Number(body.yearlyPriceSuggested),
        purchaseIntent: body.purchaseIntent as PurchaseIntent,
        comment: typeof body.comment === "string" ? body.comment : null,
      },
      authReq.user?.sid
    );
    res.status(201).json({
      item: {
        id: item.id,
        submittedAt: item.submittedAt.toISOString(),
      },
    });
  } catch (err) {
    const e = err as Error & { status?: number; code?: string };
    if (e.status) {
      res.status(e.status).json({ error: e.message, code: e.code });
      return;
    }
    res.status(500).json({ error: "Survey submit failed" });
  }
});
