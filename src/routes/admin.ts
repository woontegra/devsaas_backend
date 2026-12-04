import { Router } from "express";
import type { UserRole, UserStatus } from "@prisma/client";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/adminMiddleware.js";
import {
  AdminServiceError,
  listAdminUsers,
  getAdminUserDetail,
  createAdminUser,
  patchAdminUser,
  deactivateAdminUser,
  deleteAdminUserPermanently,
  patchAdminSubscription,
} from "../services/admin/adminUserService.js";
import {
  getAdminDashboardSummary,
  listAdminSubscriptions,
} from "../services/admin/adminDashboardService.js";
import {
  getUsageAnalytics,
  getCalculationAnalytics,
  listAdminSessions,
  getGeoAnalytics,
  listAdminAuditLogs,
  resolveDateRange,
} from "../services/admin/adminAnalyticsService.js";
import {
  getAdminPricingSurveySummary,
} from "../services/pricing/pricingSurveyService.js";
import {
  getPricingSurveySetting,
  getSalesSetting,
  setPricingSurveySetting,
  setSalesSetting,
} from "../services/settings/appSettingsService.js";
import { writeAdminAudit } from "../services/admin/adminAuditService.js";
import { YearlyDataError, getBuiltInTables, getYearlyData, saveYearlyData } from "../services/settings/yearlyDataService.js";
import { SalesMediaError, saveSalesMedia } from "../services/settings/salesMediaService.js";
import type { SalesPageContent } from "../services/settings/salesPageContent.js";
import {
  createAdminNotification,
  deactivateAdminNotification,
  getAdminNotification,
  listAdminNotifications,
  publishAdminNotification,
  updateAdminNotification,
} from "../services/notifications/adminNotificationService.js";
import {
  SupportServiceError,
  countAdminUnreadTickets,
  getAdminTicket,
  listAdminTickets,
  replyAdminTicket,
  setAdminTicketStatus,
} from "../services/support/supportService.js";

export const adminRouter = Router();

adminRouter.use(authMiddleware, adminMiddleware);

function handleAdminError(res: import("express").Response, err: unknown): void {
  if (err instanceof AdminServiceError || err instanceof SupportServiceError) {
    res.status(err.status).json({ code: err.code, error: err.message });
    return;
  }
  console.error("[admin]", err instanceof Error ? err.message : err);
  res.status(500).json({ error: "Admin operation failed" });
}

function parseBool(v: unknown): boolean | undefined {
  if (v === true || v === "true" || v === "1") return true;
  if (v === false || v === "false" || v === "0") return false;
  return undefined;
}

adminRouter.get("/dashboard/summary", async (_req, res) => {
  try {
    const summary = await getAdminDashboardSummary();
    res.json(summary);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/subscriptions", async (req, res) => {
  try {
    const q = req.query;
    const result = await listAdminSubscriptions({
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      plan: typeof q.plan === "string" ? q.plan : undefined,
      isTrial: parseBool(q.isTrial ?? q.trial),
      active: parseBool(q.active),
    });
    res.json(result);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/users", async (req, res) => {
  try {
    const q = req.query;
    const result = await listAdminUsers({
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      search: typeof q.search === "string" ? q.search : undefined,
      status: typeof q.status === "string" ? (q.status as UserStatus) : undefined,
      role: typeof q.role === "string" ? (q.role as UserRole) : undefined,
      plan: typeof q.plan === "string" ? q.plan : undefined,
      isTrial: parseBool(q.isTrial ?? q.trial),
      sort:
        q.sort === "lastLoginAt" || q.sort === "email" || q.sort === "name" || q.sort === "createdAt"
          ? q.sort
          : undefined,
      order: q.order === "asc" || q.order === "desc" ? q.order : undefined,
    });
    res.json(result);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/users/:id", async (req, res) => {
  try {
    const item = await getAdminUserDetail(req.params.id);
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/users", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const item = await createAdminUser(
      adminUserId,
      {
        name: typeof body.name === "string" ? body.name : null,
        email: String(body.email ?? ""),
        password: String(body.password ?? ""),
        role: body.role as UserRole | undefined,
        status: body.status as UserStatus | undefined,
        plan: typeof body.plan === "string" ? body.plan : undefined,
        isTrial: parseBool(body.isTrial ?? body.trial),
        startsAt: (body.startsAt as string) ?? null,
        expiresAt: (body.expiresAt as string) ?? null,
        adminNote: typeof body.adminNote === "string" ? body.adminNote : null,
        creditBalance: typeof body.creditBalance === "number" ? body.creditBalance : undefined,
      },
      authReq.user?.sid
    );
    res.status(201).json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.patch("/users/:id", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const item = await patchAdminUser(
      adminUserId,
      req.params.id,
      {
        name: body.name === undefined ? undefined : (body.name as string | null),
        email: typeof body.email === "string" ? body.email : undefined,
        role: body.role as UserRole | undefined,
        status: body.status as UserStatus | undefined,
        adminNote: body.adminNote === undefined ? undefined : (body.adminNote as string | null),
        password: typeof body.password === "string" ? body.password : undefined,
        creditBalance: typeof body.creditBalance === "number" ? body.creditBalance : undefined,
      },
      authReq.user?.sid
    );
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/users/:id/deactivate", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const item = await deactivateAdminUser(adminUserId, req.params.id, authReq.user?.sid);
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

/** DELETE /admin/users/:id — kullanıcıyı kalıcı olarak siler */
adminRouter.delete("/users/:id", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    await deleteAdminUserPermanently(adminUserId, req.params.id, authReq.user?.sid);
    res.json({ ok: true });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/users/:id/credits", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { delta?: unknown };
    const delta = typeof body.delta === "number" ? body.delta : Number(body.delta);
    const { adjustAdminUserCredits } = await import("../services/admin/adminUserService.js");
    const item = await adjustAdminUserCredits(adminUserId, req.params.id, delta, authReq.user?.sid);
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/users/:id/trial/extend", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { addedDays?: unknown; addedCredits?: unknown };
    const { extendAdminTrial } = await import("../services/admin/adminUserService.js");
    const item = await extendAdminTrial(
      adminUserId,
      req.params.id,
      {
        addedDays: typeof body.addedDays === "number" ? body.addedDays : Number(body.addedDays),
        addedCredits:
          typeof body.addedCredits === "number" ? body.addedCredits : Number(body.addedCredits),
      },
      authReq.user?.sid
    );
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/users/:id/trial/convert", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { plan?: unknown; startsAt?: unknown };
    const plan = String(body.plan ?? "").toLowerCase();
    if (plan !== "monthly" && plan !== "yearly") {
      res.status(400).json({ error: "Paket aylık veya yıllık olmalı.", code: "INVALID_PLAN" });
      return;
    }
    const { convertAdminTrialToPaid } = await import("../services/admin/adminUserService.js");
    const item = await convertAdminTrialToPaid(
      adminUserId,
      req.params.id,
      {
        plan,
        startsAt: typeof body.startsAt === "string" ? body.startsAt : undefined,
      },
      authReq.user?.sid
    );
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/demo-requests", async (_req, res) => {
  try {
    const { listAdminDemoRequests } = await import("../services/trial/demoRequestService.js");
    res.json({ items: await listAdminDemoRequests() });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/trial-config", async (_req, res) => {
  const { getPublicTrialConfig } = await import("../services/trial/demoRequestService.js");
  res.json(await getPublicTrialConfig());
});

adminRouter.get("/settings/sales", async (_req, res) => {
  try {
    res.json({ setting: await getSalesSetting() });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/sales-media", async (req, res) => {
  try {
    const item = await saveSalesMedia(req.body);
    res.status(201).json(item);
  } catch (err) {
    if (err instanceof SalesMediaError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    handleAdminError(res, err);
  }
});

adminRouter.patch("/settings/sales", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const setting = await setSalesSetting({
      monthlyPriceTl: typeof body.monthlyPriceTl === "number" ? body.monthlyPriceTl : undefined,
      yearlyPriceTl: typeof body.yearlyPriceTl === "number" ? body.yearlyPriceTl : undefined,
      demoDurationDays: typeof body.demoDurationDays === "number" ? body.demoDurationDays : undefined,
      demoCredits: typeof body.demoCredits === "number" ? body.demoCredits : undefined,
      demoRequestsEnabled: parseBool(body.demoRequestsEnabled),
      purchaseEnabled: parseBool(body.purchaseEnabled),
      page: body.page && typeof body.page === "object" ? (body.page as SalesPageContent) : undefined,
    });
    await writeAdminAudit({
      adminUserId,
      action: "SALES_SETTING_UPDATED",
      targetType: "APP_SETTING",
      targetId: "sales",
      sessionId: authReq.user?.sid,
      metadata: setting,
    });
    res.json({ setting });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.patch("/users/:id/subscription", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    let expiresAt = (body.expiresAt as string) ?? undefined;
    if (typeof body.extendDays === "number" && Number.isFinite(body.extendDays)) {
      const base = body.expiresAt
        ? new Date(String(body.expiresAt))
        : new Date();
      const from = Number.isNaN(base.getTime()) ? new Date() : base;
      const next = new Date(Math.max(from.getTime(), Date.now()));
      next.setUTCDate(next.getUTCDate() + Math.floor(body.extendDays));
      expiresAt = next.toISOString();
    }
    const item = await patchAdminSubscription(
      adminUserId,
      req.params.id,
      {
        plan: typeof body.plan === "string" ? body.plan : undefined,
        isTrial: parseBool(body.isTrial ?? body.trial),
        startsAt: (body.startsAt as string) ?? undefined,
        expiresAt,
        createNew: parseBool(body.createNew),
      },
      authReq.user?.sid
    );
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

function parseDateParam(v: unknown): Date | undefined {
  if (typeof v !== "string" || !v.trim()) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

adminRouter.get("/analytics/usage", async (req, res) => {
  try {
    const q = req.query;
    const data = await getUsageAnalytics({
      preset: (q.preset as "today" | "7d" | "30d" | "90d") || "7d",
      from: parseDateParam(q.from),
      to: parseDateParam(q.to),
    });
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/analytics/calculations", async (req, res) => {
  try {
    const q = req.query;
    const data = await getCalculationAnalytics({
      preset: (q.preset as "today" | "7d" | "30d" | "90d") || "30d",
      from: parseDateParam(q.from),
      to: parseDateParam(q.to),
    });
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/analytics/sessions", async (req, res) => {
  try {
    const q = req.query;
    const range = resolveDateRange({
      preset: (q.preset as "today" | "7d" | "30d" | "90d") || "30d",
      from: parseDateParam(q.from),
      to: parseDateParam(q.to),
    });
    const data = await listAdminSessions({
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      from: range.from,
      to: range.to,
      activeOnly: parseBool(q.activeOnly),
      userId: typeof q.userId === "string" ? q.userId : undefined,
    });
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/analytics/geo", async (req, res) => {
  try {
    const q = req.query;
    const data = await getGeoAnalytics({
      preset: (q.preset as "today" | "7d" | "30d" | "90d") || "30d",
      from: parseDateParam(q.from),
      to: parseDateParam(q.to),
    });
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/audit", async (req, res) => {
  try {
    const q = req.query;
    const data = await listAdminAuditLogs({
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      action: typeof q.action === "string" ? q.action : undefined,
      adminUserId: typeof q.adminUserId === "string" ? q.adminUserId : undefined,
      from: parseDateParam(q.from),
      to: parseDateParam(q.to),
    });
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/pricing-survey", async (_req, res) => {
  try {
    const data = await getAdminPricingSurveySummary();
    res.json(data);
  } catch (err) {
    handleAdminError(res, err);
  }
});

/* ---------- Yıllık veriler (asgari ücret, yasal faiz, ZMTS limiti) ---------- */

adminRouter.get("/yearly-data", (_req, res) => {
  res.json({ data: getYearlyData(), builtIn: getBuiltInTables() });
});

adminRouter.put("/yearly-data", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const data = await saveYearlyData(req.body);
    await writeAdminAudit({
      adminUserId,
      action: "YEARLY_DATA_UPDATED",
      targetType: "APP_SETTING",
      targetId: "yearlyData",
      sessionId: authReq.user?.sid,
      metadata: data,
    });
    res.json({ data, builtIn: getBuiltInTables() });
  } catch (err) {
    if (err instanceof YearlyDataError) {
      res.status(400).json({ error: err.message });
      return;
    }
    handleAdminError(res, err);
  }
});

adminRouter.get("/settings/pricing-survey", async (_req, res) => {
  try {
    const setting = await getPricingSurveySetting();
    res.json({ setting });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.patch("/settings/pricing-survey", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const setting = await setPricingSurveySetting({
      enabled: parseBool(body.enabled),
      audience:
        body.audience === "TRIAL" || body.audience === "ALL_NON_PAID" || body.audience === "ALL"
          ? body.audience
          : undefined,
    });
    await writeAdminAudit({
      adminUserId,
      action: "PRICING_SURVEY_SETTING_UPDATED",
      targetType: "APP_SETTING",
      targetId: "pricingSurvey",
      sessionId: authReq.user?.sid,
      metadata: setting,
    });
    res.json({ setting });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/notifications", async (req, res) => {
  try {
    const q = req.query;
    const result = await listAdminNotifications({
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
      status: typeof q.status === "string" ? q.status : undefined,
    });
    res.json(result);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/notifications/:id", async (req, res) => {
  try {
    res.json({ item: await getAdminNotification(req.params.id) });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/notifications", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const item = await createAdminNotification(
      { ...body, publish: body.publish === true },
      adminUserId
    );
    await writeAdminAudit({
      adminUserId,
      action: item.status === "PUBLISHED" ? "NOTIFICATION_PUBLISHED" : "NOTIFICATION_CREATED",
      targetType: "NOTIFICATION",
      targetId: item.id,
      sessionId: authReq.user?.sid,
      metadata: { type: item.type, audience: item.audience, status: item.status },
    });
    res.status(201).json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.patch("/notifications/:id", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const item = await updateAdminNotification(req.params.id, { ...body, publish: body.publish === true });
    await writeAdminAudit({
      adminUserId,
      action: "NOTIFICATION_UPDATED",
      targetType: "NOTIFICATION",
      targetId: item.id,
      sessionId: authReq.user?.sid,
      metadata: { status: item.status },
    });
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/notifications/:id/publish", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const item = await publishAdminNotification(req.params.id);
    await writeAdminAudit({
      adminUserId,
      action: "NOTIFICATION_PUBLISHED",
      targetType: "NOTIFICATION",
      targetId: item.id,
      sessionId: authReq.user?.sid,
    });
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/notifications/:id/deactivate", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const item = await deactivateAdminNotification(req.params.id);
    await writeAdminAudit({
      adminUserId,
      action: "NOTIFICATION_DEACTIVATED",
      targetType: "NOTIFICATION",
      targetId: item.id,
      sessionId: authReq.user?.sid,
    });
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/support/unread-count", async (_req, res) => {
  try {
    const count = await countAdminUnreadTickets();
    res.json({ count });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/support/tickets", async (req, res) => {
  try {
    const q = req.query;
    const result = await listAdminTickets({
      q: typeof q.q === "string" ? q.q : undefined,
      status: typeof q.status === "string" ? q.status : undefined,
      category: typeof q.category === "string" ? q.category : undefined,
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
    });
    res.json(result);
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.get("/support/tickets/:number", async (req, res) => {
  try {
    const item = await getAdminTicket(req.params.number);
    res.json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.post("/support/tickets/:number/messages", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { message?: unknown };
    const item = await replyAdminTicket({
      staffUserId: adminUserId,
      publicNumber: req.params.number,
      message: body.message,
    });
    await writeAdminAudit({
      adminUserId,
      action: "SUPPORT_REPLIED",
      targetType: "SUPPORT_TICKET",
      targetId: item.publicNumber,
      sessionId: authReq.user?.sid,
      metadata: { publicNumber: item.publicNumber },
    });
    res.status(201).json({ item });
  } catch (err) {
    handleAdminError(res, err);
  }
});

adminRouter.patch("/support/tickets/:number/status", async (req, res) => {
  const authReq = req as AuthRequest;
  const adminUserId = authReq.user?.userId;
  if (!adminUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const body = req.body as { status?: unknown };
    const result = await setAdminTicketStatus(req.params.number, body.status);
    await writeAdminAudit({
      adminUserId,
      action: "SUPPORT_STATUS_CHANGED",
      targetType: "SUPPORT_TICKET",
      targetId: result.item.publicNumber,
      sessionId: authReq.user?.sid,
      metadata: { from: result.previousStatus, to: result.item.status },
    });
    res.json({ item: result.item });
  } catch (err) {
    handleAdminError(res, err);
  }
});
