import { createHash } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../prisma/index.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { AnalyticsEventType } from "../services/analytics/eventTypes.js";
import { trackEventAsync } from "../services/analytics/trackEvent.js";
import { SUBSCRIPTION_REQUIRED_MESSAGE, hasActiveCalculationAccess } from "../services/calculationAccessService.js";
import { calculateGr, validateGrDraft } from "../calculations/guvenceRucu.js";
import { generateGrReport } from "../reports/guvenceRucuReport.js";

/**
 * Güvence Hesabı Rücu: hesap, rapor ve kayıtlı dosya uçları.
 * Kayıtlı dosyalar tablosunu kullanır (calculationType = "GUARANTEE_FUND_RECOURSE").
 */
export const guvenceRucuRouter = Router();

const GR_TYPE = "GUARANTEE_FUND_RECOURSE";

/** Canlıda yalnızca yönetici ya da geçerli aboneliği (deneme dahil) olan kullanıcı kullanabilir. */
async function requireActiveAccess(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) {
  const auth = req as AuthRequest;
  try {
    if (auth.user && (await hasActiveCalculationAccess(auth.user.userId, auth.user.email))) {
      next();
      return;
    }
    res.status(402).json({ code: "SUBSCRIPTION_EXPIRED", message: SUBSCRIPTION_REQUIRED_MESSAGE, error: SUBSCRIPTION_REQUIRED_MESSAGE });
  } catch {
    res.status(503).json({ error: "Erişim doğrulanamadı. Lütfen tekrar deneyin." });
  }
}

const userKey = (req: import("express").Request) => {
  const id = (req as AuthRequest).user?.userId;
  return id ? `u:${id}` : "anonymous";
};

/** Kısa süreli sınır: 15 dakikada 60 istek. */
const shortLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userKey,
  message: { error: "Kısa sürede çok fazla hesap yapıldı. Lütfen biraz sonra tekrar deneyin." },
});

/** POST /calculations/guvence-rucu/run */
guvenceRucuRouter.post("/run", authMiddleware, requireActiveAccess, shortLimit, (req, res) => {
  const { draft, errors } = validateGrDraft(req.body);
  if (!draft) {
    res.status(400).json({ errors });
    return;
  }
  try {
    const result = calculateGr(draft);
    trackEventAsync({
      type: AnalyticsEventType.CALCULATION_RUN,
      userId: (req as AuthRequest).user?.userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: GR_TYPE },
    });
    res.json({ result });
  } catch (e) {
    console.error("[guvence-rucu] hesap hatası", e);
    res.status(500).json({ error: "Hesap sırasında bir hata oluştu." });
  }
});

/** POST /calculations/guvence-rucu/report?format=docx|pdf|udf — sonuç sunucuda yeniden hesaplanır. */
guvenceRucuRouter.post("/report", authMiddleware, requireActiveAccess, shortLimit, async (req, res) => {
  const format = req.query.format === "pdf" ? "pdf" : req.query.format === "udf" ? "udf" : "docx";
  const { draft, errors } = validateGrDraft(req.body);
  if (!draft) {
    res.status(400).json({ errors });
    return;
  }
  try {
    const result = calculateGr(draft);
    const buf = await generateGrReport(draft, result, format);
    trackEventAsync({
      type: AnalyticsEventType.REPORT_CREATED,
      userId: (req as AuthRequest).user?.userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: GR_TYPE, format },
    });
    res.setHeader(
      "Content-Type",
      format === "pdf"
        ? "application/pdf"
        : format === "udf"
          ? "application/octet-stream"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", `attachment; filename="guvence-hesabi-rucu.${format}"`);
    res.send(buf);
  } catch (e) {
    console.error("[guvence-rucu] rapor hatası", e);
    res.status(500).json({ error: "Rapor oluşturulamadı." });
  }
});

function readSaveBody(body: unknown): { displayName: string; draft: Record<string, unknown>; result: unknown } | null {
  const b = (body ?? {}) as { displayName?: unknown; draft?: unknown; result?: unknown };
  const displayName = typeof b.displayName === "string" ? b.displayName.trim().slice(0, 200) : "";
  if (!displayName || !b.draft || typeof b.draft !== "object") return null;
  return { displayName, draft: b.draft as Record<string, unknown>, result: b.result ?? null };
}

const dateOf = (v: unknown) => (typeof v === "string" && v ? v : null);

/** POST /calculations/guvence-rucu/saved — yeni dosya */
guvenceRucuRouter.post("/saved", authMiddleware, requireActiveAccess, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const body = readSaveBody(req.body);
  if (!body) {
    res.status(400).json({ message: "Dosya adı ve hesap bilgileri zorunludur." });
    return;
  }
  try {
    const row = await prisma.savedCalculation.create({
      data: {
        userId,
        calculationType: GR_TYPE,
        title: body.displayName,
        displayName: body.displayName,
        eventDate: dateOf(body.draft.eventDate),
        calculationDate: dateOf(body.draft.calculationDate),
        inputHash: createHash("sha256").update(JSON.stringify(body.draft), "utf8").digest("hex"),
        calculationHashVersion: 0,
        inputSnapshotJson: body.draft as object,
        resultSnapshotJson: body.result ? (body.result as object) : undefined,
        status: "SAVED",
      },
    });
    res.status(201).json({ item: { id: row.id, displayName: row.displayName, updatedAt: row.updatedAt } });
  } catch (e) {
    console.error("[guvence-rucu] kayıt hatası", e);
    res.status(500).json({ message: "Kayıt işlemi başarısız." });
  }
});

/** PUT /calculations/guvence-rucu/saved/:id — mevcut dosyayı güncelle */
guvenceRucuRouter.put("/saved/:id", authMiddleware, requireActiveAccess, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const body = readSaveBody(req.body);
  if (!body) {
    res.status(400).json({ message: "Dosya adı ve hesap bilgileri zorunludur." });
    return;
  }
  try {
    const existing = await prisma.savedCalculation.findFirst({ where: { id: req.params.id, userId, calculationType: GR_TYPE } });
    if (!existing) {
      res.status(404).json({ message: "Kayıtlı dosya bulunamadı." });
      return;
    }
    const row = await prisma.savedCalculation.update({
      where: { id: existing.id },
      data: {
        title: body.displayName,
        displayName: body.displayName,
        eventDate: dateOf(body.draft.eventDate),
        calculationDate: dateOf(body.draft.calculationDate),
        inputHash: createHash("sha256").update(JSON.stringify(body.draft), "utf8").digest("hex"),
        inputSnapshotJson: body.draft as object,
        resultSnapshotJson: body.result ? (body.result as object) : undefined,
      },
    });
    res.json({ item: { id: row.id, displayName: row.displayName, updatedAt: row.updatedAt } });
  } catch (e) {
    console.error("[guvence-rucu] güncelleme hatası", e);
    res.status(500).json({ message: "Kayıt işlemi başarısız." });
  }
});
