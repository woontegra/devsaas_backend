import { Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import type { CalculationDraft } from "../calculations/types.js";
import {
  saveCompletedCalculation,
  saveNamedCalculation,
  updateNamedCalculation,
  listSavedCalculations,
  getSavedCalculation,
  deleteSavedCalculation,
  SavedCalculationError,
} from "../services/savedCalculationService.js";

export const savedCalculationsRouter = Router();

function handleSavedError(res: import("express").Response, err: unknown): void {
  if (err instanceof SavedCalculationError) {
    res.status(err.status).json({ code: err.code, message: err.message });
    return;
  }
  console.error("[calculations/saved]", err instanceof Error ? err.message : err);
  res.status(500).json({ code: "SAVE_FAILED", message: "Kayıt işlemi başarısız." });
}

/**
 * POST /calculations/saved
 * Named file (DEATH/INJURY): { draft, displayName, resultSnapshot? }
 * Completed INJURY (result phase): { draft, inputHash }
 */
savedCalculationsRouter.post("/", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  const email = (req as AuthRequest).user?.email;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const body = req.body as {
    draft?: CalculationDraft;
    inputHash?: string;
    displayName?: string;
    resultSnapshot?: unknown | null;
  };

  if (!body.draft?.calculationType) {
    res.status(400).json({ code: "INVALID_BODY", message: "Dosya bilgileri eksik gönderildi." });
    return;
  }

  try {
    const type = body.draft.calculationType;
    const isNamedFileSave =
      type === "TRAFFIC_DEATH" ||
      type === "WORK_DEATH" ||
      type === "WORK_INJURY" ||
      type === "SGK_RECOURSE_INJURY" ||
      type === "SGK_RECOURSE_DEATH" ||
      type === "GUARANTEE_FUND_INJURY" ||
      type === "GUARANTEE_FUND_DEATH" ||
      type === "GUARANTEE_RECOURSE_INJURY" || type === "MALPRACTICE_INJURY" ||
      type === "GUARANTEE_RECOURSE_DEATH" || type === "MALPRACTICE_DEATH" ||
      (type === "TRAFFIC_INJURY" && typeof body.displayName === "string");

    if (isNamedFileSave) {
      const saved = await saveNamedCalculation({
        userId,
        email,
        draft: body.draft,
        displayName: body.displayName ?? "",
        resultSnapshot: body.resultSnapshot,
      });
      res.status(201).json({ item: saved });
      return;
    }

    if (typeof body.inputHash !== "string" || !body.inputHash.trim()) {
      res.status(400).json({ code: "INVALID_BODY", message: "Dosya bilgileri eksik gönderildi." });
      return;
    }

    const saved = await saveCompletedCalculation({
      userId,
      email,
      draft: body.draft,
      clientInputHash: body.inputHash.trim(),
    });
    res.status(201).json({ item: saved });
  } catch (err) {
    handleSavedError(res, err);
  }
});

/**
 * PUT /calculations/saved/:id
 * TRAFFIC_DEATH / TRAFFIC_INJURY güncelleme (aynı kayıt)
 */
savedCalculationsRouter.put("/:id", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  const email = (req as AuthRequest).user?.email;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const body = req.body as {
    draft?: CalculationDraft;
    displayName?: string;
    resultSnapshot?: unknown | null;
  };

  if (
    !body.draft ||
    (body.draft.calculationType !== "TRAFFIC_DEATH" &&
      body.draft.calculationType !== "TRAFFIC_INJURY" &&
      body.draft.calculationType !== "WORK_DEATH" &&
      body.draft.calculationType !== "WORK_INJURY" &&
      body.draft.calculationType !== "SGK_RECOURSE_INJURY" &&
      body.draft.calculationType !== "SGK_RECOURSE_DEATH" &&
      body.draft.calculationType !== "GUARANTEE_FUND_INJURY" &&
      body.draft.calculationType !== "GUARANTEE_FUND_DEATH" &&
      body.draft.calculationType !== "GUARANTEE_RECOURSE_INJURY" && body.draft.calculationType !== "MALPRACTICE_INJURY" &&
      body.draft.calculationType !== "GUARANTEE_RECOURSE_DEATH" && body.draft.calculationType !== "MALPRACTICE_DEATH")
  ) {
    res.status(400).json({
      code: "INVALID_BODY",
      message: "Dosya bilgileri eksik gönderildi.",
    });
    return;
  }

  try {
    const saved = await updateNamedCalculation({
      userId,
      email,
      id: req.params.id,
      draft: body.draft,
      displayName: body.displayName ?? "",
      resultSnapshot: body.resultSnapshot,
    });
    res.status(200).json({ item: saved });
  } catch (err) {
    handleSavedError(res, err);
  }
});

/**
 * GET /calculations/saved
 */
savedCalculationsRouter.get("/", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const items = await listSavedCalculations(userId);
    res.json({ items, total: items.length });
  } catch (err) {
    handleSavedError(res, err);
  }
});

/**
 * GET /calculations/saved/:id
 */
savedCalculationsRouter.get("/:id", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const item = await getSavedCalculation(userId, req.params.id);
    res.json({ item });
  } catch (err) {
    handleSavedError(res, err);
  }
});

/**
 * DELETE /calculations/saved/:id
 */
savedCalculationsRouter.delete("/:id", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    await deleteSavedCalculation(userId, req.params.id);
    res.status(204).send();
  } catch (err) {
    handleSavedError(res, err);
  }
});
