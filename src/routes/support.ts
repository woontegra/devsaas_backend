import { Router } from "express";
import { authMiddleware, type AuthRequest } from "../middleware/authMiddleware.js";
import { SupportServiceError, createMyTicket, getMyTicket, listMyTickets, readAttachmentForActor, replyMyTicket } from "../services/support/supportService.js";

export const supportRouter = Router();

supportRouter.use(authMiddleware);

function handleError(res: import("express").Response, err: unknown): void {
  if (err instanceof SupportServiceError) {
    res.status(err.status).json({ code: err.code, error: err.message });
    return;
  }
  console.error("[support]", err instanceof Error ? err.message : err);
  res.status(500).json({ error: "Destek işlemi başarısız." });
}

supportRouter.get("/tickets", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : undefined;
    const result = await listMyTickets(userId, pageSize);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

supportRouter.post("/tickets", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { category?: unknown; subject?: unknown; message?: unknown; attachment?: unknown };
    const item = await createMyTicket({
      userId,
      category: body.category,
      subject: body.subject,
      message: body.message,
      attachment: body.attachment,
    });
    res.status(201).json({ item });
  } catch (err) {
    handleError(res, err);
  }
});

supportRouter.get("/attachments/:id", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const file = await readAttachmentForActor({
      userId,
      email: auth.user?.email,
      attachmentId: req.params.id,
    });
    const safeName = file.fileName.replace(/["\r\n]/g, "");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    res.send(file.data);
  } catch (err) {
    handleError(res, err);
  }
});

supportRouter.get("/tickets/:number", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const item = await getMyTicket(userId, req.params.number);
    res.json({ item });
  } catch (err) {
    handleError(res, err);
  }
});

supportRouter.post("/tickets/:number/messages", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { message?: unknown; attachment?: unknown };
    const item = await replyMyTicket({
      userId,
      publicNumber: req.params.number,
      message: body.message,
      attachment: body.attachment,
    });
    res.status(201).json({ item });
  } catch (err) {
    handleError(res, err);
  }
});
