import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { authRouter } from "./routes/auth.js";
import { adminRouter } from "./routes/admin.js";
import { demoRouter } from "./routes/demo.js";
import { salesSettingsRouter } from "./routes/salesSettings.js";
import { readSalesMedia } from "./services/settings/salesMediaService.js";
import { actuarialRouter } from "./routes/actuarial.js";
import { reportRouter } from "./routes/report.js";
import { calculationsRouter } from "./routes/calculations.js";
import { savedCalculationsRouter } from "./routes/savedCalculations.js";
import { denklestiriciRouter } from "./routes/denklestirici.js";
import { guvenceRucuRouter } from "./routes/guvenceRucu.js";
import { pricingSurveyRouter } from "./routes/pricingSurvey.js";
import { clientAnalyticsRouter } from "./routes/clientAnalytics.js";
import { notificationsRouter } from "./routes/notifications.js";
import { supportRouter } from "./routes/support.js";
import { resolveJwtSecret } from "./middleware/authMiddleware.js";
import { authRateLimit } from "./middleware/authRateLimit.js";
import { internalLicenseRouter } from "./routes/internalLicense.js";
import { yearlyDataRouter } from "./routes/yearlyData.js";
import { loadYearlyData } from "./services/settings/yearlyDataService.js";

const nodeEnv = process.env.NODE_ENV ?? "development";

// Production'da JWT_SECRET zorunlu — uygulama başlamasın
try {
  resolveJwtSecret();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

const app = express();

// Railway / reverse-proxy arkasında doğru client IP (X-Forwarded-For)
const trustProxyRaw = process.env.TRUST_PROXY;
if (trustProxyRaw === "false" || trustProxyRaw === "0") {
  app.set("trust proxy", false);
} else if (trustProxyRaw && /^\d+$/.test(trustProxyRaw)) {
  app.set("trust proxy", Number(trustProxyRaw));
} else {
  app.set("trust proxy", 1);
}

const allowedOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:5174")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    exposedHeaders: ["Content-Disposition"],
  })
);

if (nodeEnv === "production") {
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 100,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests" },
    })
  );
}

app.use(express.json({ limit: "12mb" }));

app.use("/auth/login", authRateLimit);
app.use("/auth/register", authRateLimit);
app.use("/auth/forgot-password", authRateLimit);
app.use("/auth/reset-password", authRateLimit);
app.use("/demo", demoRouter);
app.use("/sales-settings", salesSettingsRouter);
app.get("/sales-media/:id", async (req, res) => {
  const media = await readSalesMedia(req.params.id);
  const allowed = media && ["image/png", "image/jpeg", "image/webp"].includes(media.mimeType);
  if (!media || !allowed) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", media.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(media.data);
});
app.use("/internal/license", internalLicenseRouter);
app.use("/auth", authRouter);
app.use("/admin", adminRouter);
app.use("/yearly-data", yearlyDataRouter);
app.use("/pricing-survey", pricingSurveyRouter);
app.use("/analytics", clientAnalyticsRouter);
app.use("/notifications", notificationsRouter);
app.use("/support", supportRouter);
app.use("/calculations/saved", savedCalculationsRouter);
app.use("/calculations/denklestirici", denklestiriciRouter);
app.use("/calculations/guvence-rucu", guvenceRucuRouter);
app.use("/calculations", calculationsRouter);
app.use("/", actuarialRouter);
app.use("/", reportRouter);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const msg = err instanceof Error ? err.message : "Server error";
    if (msg === "Not allowed by CORS") {
      res.status(403).json({ error: "CORS origin not allowed" });
      return;
    }
    if (nodeEnv !== "production") {
      console.error("[error]", msg);
    }
    res.status(500).json({ error: "Internal server error" });
  }
);

// Panelden girilen yıllık verileri (asgari ücret, yasal faiz) hesap tablolarına işle.
void loadYearlyData();

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
