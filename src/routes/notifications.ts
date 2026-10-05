import { Router } from "express";
import { authMiddleware, type AuthRequest } from "../middleware/authMiddleware.js";
import {
  dismissNotification,
  getUnreadCount,
  listCriticalBanners,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notifications/notificationUserService.js";

export const notificationsRouter = Router();

notificationsRouter.use(authMiddleware);

notificationsRouter.get("/", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const q = req.query;
  const filter = typeof q.filter === "string" ? q.filter : undefined;
  const result = await listUserNotifications({
    userId,
    email: auth.user?.email,
    filter,
    page: q.page ? Number(q.page) : undefined,
    pageSize: q.pageSize ? Number(q.pageSize) : undefined,
  });
  res.json(result);
});

notificationsRouter.get("/unread-count", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const count = await getUnreadCount(userId, auth.user?.email);
  res.json({ count });
});

notificationsRouter.get("/critical", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const items = await listCriticalBanners(userId, auth.user?.email);
  res.json({ items });
});

notificationsRouter.post("/read-all", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const result = await markAllNotificationsRead({
    userId,
    email: auth.user?.email,
    sessionId: auth.user?.sid,
  });
  res.json(result);
});

notificationsRouter.post("/:id/read", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const body = req.body as { open?: unknown };
  const result = await markNotificationRead({
    userId,
    email: auth.user?.email,
    notificationId: req.params.id,
    sessionId: auth.user?.sid,
    opened: body?.open === true,
  });
  if (!result.ok) {
    res.status(404).json({ error: "Bildirim bulunamadı." });
    return;
  }
  res.json({ ok: true });
});

notificationsRouter.post("/:id/dismiss", async (req, res) => {
  const auth = req as AuthRequest;
  const userId = auth.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const result = await dismissNotification({
    userId,
    email: auth.user?.email,
    notificationId: req.params.id,
  });
  if (!result.ok) {
    res.status(404).json({ error: "Bildirim bulunamadı." });
    return;
  }
  res.json({ ok: true });
});
