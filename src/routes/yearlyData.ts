import { Router } from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { getPublicYearlyData } from "../services/settings/yearlyDataService.js";

/**
 * GET /yearly-data — panelden eklenen yıllık veriler (giriş yapmış her kullanıcı).
 * Ekran tarafı bunları kendi tablolarına ekler (asgari ücret, ZMTS limiti, brütten nete çevirme).
 */
export const yearlyDataRouter = Router();

yearlyDataRouter.get("/", authMiddleware, (_req, res) => {
  res.json(getPublicYearlyData());
});
