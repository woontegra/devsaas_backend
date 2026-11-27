import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import {
  calculateDenklestirici,
  validateDenklestiriciInput,
} from "../calculations/denklestirici/calculateDenklestirici.js";

/**
 * Denkleştirici adalet hesabı.
 * Veri tabloları yalnızca sunucuda durur; bu uç nokta tablo değil, sadece hesap sonucu döndürür.
 * Toplu veri çekmeyi zorlaştırmak için kullanıcı başına istek sınırı vardır.
 */
export const denklestiriciRouter = Router();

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

/** POST /calculations/denklestirici/run */
denklestiriciRouter.post("/run", authMiddleware, shortLimit, dailyLimit, (req, res) => {
  const { input, errors } = validateDenklestiriciInput(req.body);
  if (!input) {
    res.status(400).json({ errors });
    return;
  }
  try {
    const result = calculateDenklestirici(input);
    res.json({ result });
  } catch (e) {
    console.error("[denklestirici] hesap hatası", e);
    res.status(500).json({ error: "Hesap sırasında bir hata oluştu." });
  }
});
