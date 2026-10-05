import { Router } from "express";
import { getSalesSetting } from "../services/settings/appSettingsService.js";

export const salesSettingsRouter = Router();

salesSettingsRouter.get("/", async (_req, res) => {
  res.json(await getSalesSetting());
});
