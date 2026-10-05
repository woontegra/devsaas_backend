import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  createDemoAccount,
  DemoRequestError,
  getPublicTrialConfig,
} from "../services/trial/demoRequestService.js";

export const demoRouter = Router();

const demoRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many demo requests. Try again later." },
});

demoRouter.get("/config", async (_req, res) => {
  res.json(await getPublicTrialConfig());
});

demoRouter.post("/request", demoRateLimit, async (req, res) => {
  try {
    const body = req.body as {
      email?: string;
      phone?: string;
      password?: string;
      name?: string;
    };
    const result = await createDemoAccount({
      email: typeof body.email === "string" ? body.email : "",
      phone: typeof body.phone === "string" ? body.phone : "",
      password: typeof body.password === "string" ? body.password : "",
      name: typeof body.name === "string" ? body.name : null,
    });
    res.status(201).json({
      message: "Deneme hesabınız oluşturuldu. Giriş yaparak kullanmaya başlayabilirsiniz.",
      email: result.email,
      trial: result.trial,
    });
  } catch (e) {
    if (e instanceof DemoRequestError) {
      res.status(e.status).json({ error: e.message, code: e.code });
      return;
    }
    console.error("[demo/request]", e);
    res.status(500).json({ error: "Demo talebi başarısız", code: "DEMO_FAILED" });
  }
});
