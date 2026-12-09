import { createHash } from "node:crypto";
import { Router } from "express";
import { prisma } from "../prisma/index.js";
import { generateDenklestiriciReport } from "../reports/denklestirici/denklestiriciReport.js";
import rateLimit from "express-rate-limit";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { AnalyticsEventType } from "../services/analytics/eventTypes.js";
import { trackEventAsync } from "../services/analytics/trackEvent.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { SUBSCRIPTION_REQUIRED_MESSAGE, hasActiveCalculationAccess } from "../services/calculationAccessService.js";
import {
  calculateDenklestirici,
  convertPayment,
  validateDenklestiriciInput,
} from "../calculations/denklestirici/calculateDenklestirici.js";

/**
 * Denkleştirici adalet hesabı.
 * Veri tabloları yalnızca sunucuda durur; bu uç nokta tablo değil, sadece hesap sonucu döndürür.
 * Toplu veri çekmeyi zorlaştırmak için kullanıcı başına istek sınırı vardır.
 */
export const denklestiriciRouter = Router();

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

/** Kısa süreli sınır: 15 dakikada 40 hesap. */
const shortLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userKey,
  message: { error: "Kısa sürede çok fazla hesap yapıldı. Lütfen biraz sonra tekrar deneyin." },
});

/** Günlük sınır: 24 saatte 300 hesap. */
const dailyLimit = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userKey,
  message: { error: "Günlük hesap sınırına ulaşıldı. Lütfen yarın tekrar deneyin." },
});

/** Çeviri sınırı: 15 dakikada 150 istek (her istek tek ödemenin tek kurunu döndürür). */
const convertLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 150,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userKey,
  message: { error: "Kısa sürede çok fazla çeviri yapıldı. Lütfen biraz sonra tekrar deneyin." },
});

/**
 * POST /calculations/denklestirici/convert
 * Gövde: { date, amount, unit, goldKarat? } — 1. sayfada tek ödemenin TL çevirisini gösterir.
 */
denklestiriciRouter.post("/convert", authMiddleware, requireActiveAccess, convertLimit, (req, res) => {
  const b = (req.body ?? {}) as { date?: unknown; amount?: unknown; unit?: unknown; goldKarat?: unknown };
  const date = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : "";
  const amount = typeof b.amount === "number" && Number.isFinite(b.amount) && b.amount > 0 ? b.amount : 0;
  const unit = b.unit;
  const karat = b.goldKarat ?? 24;
  if (!date || !amount || !["USD", "EUR", "DEM", "GOLD"].includes(unit as string) || ![24, 22, 18, 14].includes(karat as number)) {
    res.status(400).json({ error: "Geçersiz çeviri isteği." });
    return;
  }
  const out = convertPayment({
    date,
    amount,
    unit: unit as "USD" | "EUR" | "DEM" | "GOLD",
    ...(unit === "GOLD" ? { goldKarat: karat as 24 | 22 | 18 | 14 } : {}),
  });
  if (out.error || !out.conversion) {
    res.json({ error: out.error ?? "Çeviri yapılamadı." });
    return;
  }
  res.json({ text: out.conversion.text, amountTl: out.conversion.amountTl });
});

/** POST /calculations/denklestirici/run */
denklestiriciRouter.post("/run", authMiddleware, requireActiveAccess, shortLimit, dailyLimit, (req, res) => {
  const { input, errors } = validateDenklestiriciInput(req.body);
  if (!input) {
    res.status(400).json({ errors });
    return;
  }
  try {
    const result = calculateDenklestirici(input);
    trackEventAsync({
      type: AnalyticsEventType.CALCULATION_RUN,
      userId: (req as AuthRequest).user?.userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: "DENKLESTIRICI" },
    });
    res.json({ result });
  } catch (e) {
    console.error("[denklestirici] hesap hatası", e);
    res.status(500).json({ error: "Hesap sırasında bir hata oluştu." });
  }
});

/**
 * POST /calculations/denklestirici/report?format=docx|pdf|udf
 * Gövde: hesap girdileri + { fileNo, parties }. Sonuç sunucuda yeniden hesaplanır.
 */
denklestiriciRouter.post("/report", authMiddleware, requireActiveAccess, shortLimit, dailyLimit, async (req, res) => {
  const format = req.query.format === "pdf" ? "pdf" : req.query.format === "udf" ? "udf" : "docx";
  const { input, errors } = validateDenklestiriciInput(req.body);
  if (!input) {
    res.status(400).json({ errors });
    return;
  }
  const body = (req.body ?? {}) as { fileNo?: unknown; parties?: unknown };
  const meta = {
    fileNo: typeof body.fileNo === "string" ? body.fileNo.slice(0, 200) : undefined,
    parties: typeof body.parties === "string" ? body.parties.slice(0, 300) : undefined,
  };
  try {
    const result = calculateDenklestirici(input);
    const buf = await generateDenklestiriciReport(result, meta, format);
    trackEventAsync({
      type: AnalyticsEventType.REPORT_CREATED,
      userId: (req as AuthRequest).user?.userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: "DENKLESTIRICI", format },
    });
    const base = `denklestirici-adalet-${input.caseDate}`;
    res.setHeader(
      "Content-Type",
      format === "pdf"
        ? "application/pdf"
        : format === "udf"
          ? "application/octet-stream"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${base}.${format}"`);
    res.send(buf);
  } catch (e) {
    console.error("[denklestirici] rapor hatası", e);
    res.status(500).json({ error: "Rapor oluşturulamadı." });
  }
});

/* ---------- Kaydetme ----------
 * Kayıtlı dosyalar tablosunu kullanır (calculationType = "DENKLESTIRICI").
 * Durum "SAVED" olarak tutulur; trafik hesaplarının "tamamlanan hesap" sayımlarını
 * (deneme hakkı, fiyat anketi, istatistik) etkilemez.
 */
const DK_TYPE = "DENKLESTIRICI";

function readSaveBody(body: unknown): { displayName: string; draft: unknown; result: unknown } | null {
  const b = (body ?? {}) as { displayName?: unknown; draft?: unknown; result?: unknown };
  const displayName = typeof b.displayName === "string" ? b.displayName.trim().slice(0, 200) : "";
  if (!displayName || !b.draft || typeof b.draft !== "object") return null;
  return { displayName, draft: b.draft, result: b.result ?? null };
}

function caseDateOf(draft: unknown): string | null {
  const d = (draft as { caseDate?: unknown })?.caseDate;
  return typeof d === "string" && d ? d : null;
}

function firstPaymentDateOf(draft: unknown): string | null {
  const ps = (draft as { payments?: { date?: unknown }[] })?.payments;
  if (!Array.isArray(ps)) return null;
  const dates = ps.map((p) => (typeof p?.date === "string" ? p.date : "")).filter(Boolean).sort();
  return dates[0] ?? null;
}

/** POST /calculations/denklestirici/saved — yeni dosya */
denklestiriciRouter.post("/saved", authMiddleware, requireActiveAccess, async (req, res) => {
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
        calculationType: DK_TYPE,
        title: body.displayName,
        displayName: body.displayName,
        eventDate: firstPaymentDateOf(body.draft),
        calculationDate: caseDateOf(body.draft),
        inputHash: createHash("sha256").update(JSON.stringify(body.draft), "utf8").digest("hex"),
        calculationHashVersion: 0,
        inputSnapshotJson: body.draft as object,
        resultSnapshotJson: body.result ? (body.result as object) : undefined,
        status: "SAVED",
      },
    });
    res.status(201).json({ item: { id: row.id, displayName: row.displayName, updatedAt: row.updatedAt } });
  } catch (e) {
    console.error("[denklestirici] kayıt hatası", e);
    res.status(500).json({ message: "Kayıt işlemi başarısız." });
  }
});

/** PUT /calculations/denklestirici/saved/:id — mevcut dosyayı güncelle */
denklestiriciRouter.put("/saved/:id", authMiddleware, requireActiveAccess, async (req, res) => {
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
    const existing = await prisma.savedCalculation.findFirst({ where: { id: req.params.id, userId, calculationType: DK_TYPE } });
    if (!existing) {
      res.status(404).json({ message: "Kayıtlı dosya bulunamadı." });
      return;
    }
    const row = await prisma.savedCalculation.update({
      where: { id: existing.id },
      data: {
        title: body.displayName,
        displayName: body.displayName,
        eventDate: firstPaymentDateOf(body.draft),
        calculationDate: caseDateOf(body.draft),
        inputHash: createHash("sha256").update(JSON.stringify(body.draft), "utf8").digest("hex"),
        inputSnapshotJson: body.draft as object,
        resultSnapshotJson: body.result ? (body.result as object) : undefined,
      },
    });
    res.json({ item: { id: row.id, displayName: row.displayName, updatedAt: row.updatedAt } });
  } catch (e) {
    console.error("[denklestirici] güncelleme hatası", e);
    res.status(500).json({ message: "Kayıt işlemi başarısız." });
  }
});
