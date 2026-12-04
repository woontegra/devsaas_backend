import { Router } from "express";
import bcrypt from "bcrypt";
import { prisma } from "../prisma/index.js";
import { createToken, authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { getUserAccessProfile } from "../services/subscriptionAccessService.js";
import { confirmPasswordReset, requestPasswordReset } from "../services/passwordResetService.js";
import { startUserSession, heartbeatSession, endUserSession } from "../services/session/userSessionService.js";
import { AnalyticsEventType } from "../services/analytics/eventTypes.js";
import { trackEventAsync } from "../services/analytics/trackEvent.js";

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  // Herkese açık kayıt kapalı: hesapları yönetici açar, deneme için demo talebi kullanılır.
  // (Eskiden bu uçtan kayıt olan herkes 1 yıllık abonelik alıyordu.)
  if (process.env.ENABLE_PUBLIC_REGISTER !== "true") {
    res.status(403).json({ error: "Kayıt kapalı.", code: "REGISTER_DISABLED", message: "Yeni hesap açmak için demo talebi oluşturun ya da bizimle iletişime geçin." });
    return;
  }
  try {
    const { email, password, name } = req.body as {
      email?: string;
      password?: string;
      name?: string;
    };
    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      res.status(400).json({ error: "Email and password required" });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters" });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existing) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const oneYear = new Date();
    oneYear.setFullYear(oneYear.getFullYear() + 1);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: typeof name === "string" && name.trim() ? name.trim() : null,
        role: "USER",
        status: "ACTIVE",
        subscriptions: {
          create: {
            plan: "starter",
            startsAt: new Date(),
            expiresAt: oneYear,
            isTrial: false,
          },
        },
      },
      select: { id: true, email: true, name: true, createdAt: true },
    });

    trackEventAsync({
      type: AnalyticsEventType.USER_CREATED,
      userId: user.id,
      props: { source: "register", plan: "starter" },
    });

    const { sessionId } = await startUserSession({ userId: user.id, req });
    const token = createToken({ userId: user.id, email: user.email, sid: sessionId });
    res.status(201).json({
      user: { id: user.id, email: user.email, name: user.name },
      token,
      sessionId,
    });
  } catch {
    res.status(500).json({ error: "Registration failed" });
  }
});

authRouter.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      res.status(400).json({ error: "Email and password required" });
      return;
    }
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: {
        id: true,
        email: true,
        name: true,
        passwordHash: true,
        status: true,
        deletedAt: true,
      },
    });
    if (!user || user.deletedAt) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }
    if (user.status !== "ACTIVE") {
      res.status(403).json({
        error: "Account is not active",
        code: "ACCOUNT_INACTIVE",
      });
      return;
    }

    const { sessionId } = await startUserSession({ userId: user.id, req });
    const token = createToken({ userId: user.id, email: user.email, sid: sessionId });
    res.json({
      user: { id: user.id, email: user.email, name: user.name },
      token,
      sessionId,
    });
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[auth/login]", err instanceof Error ? err.message : err);
    }
    res.status(500).json({ error: "Login failed" });
  }
});

authRouter.post("/logout", authMiddleware, async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  const sessionId =
    authReq.user?.sid ||
    (typeof (req.body as { sessionId?: string })?.sessionId === "string"
      ? (req.body as { sessionId: string }).sessionId
      : null);

  if (userId && sessionId) {
    try {
      await endUserSession({ userId, sessionId, reason: "LOGOUT" });
    } catch {
      // best-effort
    }
  }
  res.json({ ok: true });
});

authRouter.post("/session/heartbeat", authMiddleware, async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const bodySid =
    typeof (req.body as { sessionId?: unknown })?.sessionId === "string"
      ? (req.body as { sessionId: string }).sessionId
      : null;
  const sessionId = bodySid || authReq.user?.sid;
  if (!sessionId) {
    res.status(400).json({ error: "sessionId required", code: "SESSION_REQUIRED" });
    return;
  }

  try {
    const result = await heartbeatSession({ userId, sessionId });
    if (!result.ok) {
      res.status(409).json({ ok: false, code: result.reason ?? "SESSION_INACTIVE" });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Heartbeat failed" });
  }
});

authRouter.get("/me", authMiddleware, async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const profile = await getUserAccessProfile(userId, authReq.user?.email ?? null);
    if (profile.status !== "ACTIVE") {
      res.status(403).json({ error: "Account is not active", code: "ACCOUNT_INACTIVE" });
      return;
    }
    let pricingSurvey = null as null | Awaited<
      ReturnType<typeof import("../services/pricing/pricingSurveyService.js").getPricingSurveyStatusForUser>
    >;
    try {
      const { getPricingSurveyStatusForUser } = await import(
        "../services/pricing/pricingSurveyService.js"
      );
      pricingSurvey = await getPricingSurveyStatusForUser(userId);
    } catch {
      pricingSurvey = null;
    }
    let trial = null as null | Awaited<
      ReturnType<typeof import("../services/trial/trialEntitlementService.js").getTrialEntitlement>
    >;
    try {
      const { getTrialEntitlement } = await import("../services/trial/trialEntitlementService.js");
      trial = await getTrialEntitlement(userId);
    } catch {
      trial = null;
    }
    let phoneNormalized: string | null = null;
    let trialCreditsGranted: number | null = null;
    try {
      const rows = await prisma.$queryRaw<
        Array<{ phoneNormalized: string | null; trialCreditsGranted: number | null }>
      >`
        SELECT "phoneNormalized", "trialCreditsGranted" FROM "User" WHERE "id" = ${userId} LIMIT 1
      `;
      phoneNormalized = rows[0]?.phoneNormalized ?? null;
      trialCreditsGranted = rows[0]?.trialCreditsGranted ?? null;
    } catch {
      phoneNormalized = null;
      trialCreditsGranted = null;
    }
    res.json({
      user: {
        id: userId,
        email: profile.email,
        name: profile.name,
        role: profile.role,
        status: profile.status,
        creditBalance: profile.creditBalance,
        phoneNormalized,
        trialCreditsGranted,
      },
      sessionId: authReq.user?.sid ?? null,
      capabilities: {
        canSaveCalculation: profile.canSaveCalculation,
        plan: profile.plan,
        subscriptionActive: profile.subscriptionActive,
        subscriptionExpiresAt: profile.subscriptionExpiresAt,
        subscriptionStartsAt: profile.subscriptionStartsAt,
        isTrial: profile.isTrial,
        isAdmin: profile.isAdmin,
        creditBalance: profile.creditBalance,
      },
      trial,
      pricingSurvey,
    });
  } catch {
    res.status(500).json({ error: "Failed to load profile" });
  }
});

authRouter.patch("/me", authMiddleware, async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const { updateAccountProfile } = await import("../services/account/accountProfileService.js");
    const body = req.body as { name?: unknown; phone?: unknown };
    const profile = await updateAccountProfile(userId, {
      name: body.name === undefined ? undefined : (body.name as string | null),
      phone: body.phone === undefined ? undefined : (body.phone as string | null),
    });
    res.json({ user: profile });
  } catch (err) {
    const { AccountServiceError } = await import("../services/account/accountProfileService.js");
    if (err instanceof AccountServiceError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: "Profile update failed" });
  }
});

authRouter.post("/change-password", authMiddleware, async (req, res) => {
  const authReq = req as AuthRequest;
  const userId = authReq.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const { changeAccountPassword } = await import("../services/account/accountProfileService.js");
    const body = req.body as { currentPassword?: unknown; newPassword?: unknown };
    await changeAccountPassword(userId, {
      currentPassword: String(body.currentPassword ?? ""),
      newPassword: String(body.newPassword ?? ""),
    });
    res.json({ ok: true, message: "Şifreniz başarıyla değiştirildi." });
  } catch (err) {
    const { AccountServiceError } = await import("../services/account/accountProfileService.js");
    if (err instanceof AccountServiceError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: "Password change failed" });
  }
});

authRouter.post("/forgot-password", async (req, res) => {
  try {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    const result = await requestPasswordReset(email);
    res.status(result.status).json(result.body);
  } catch {
    res.status(500).json({ error: "Password reset request failed" });
  }
});

authRouter.post("/reset-password", async (req, res) => {
  try {
    const body = req.body as { token?: unknown; newPassword?: unknown } | undefined;
    const result = await confirmPasswordReset(body?.token, body?.newPassword);
    res.status(result.status).json(result.body);
  } catch {
    res.status(500).json({ error: "Password reset failed" });
  }
});
