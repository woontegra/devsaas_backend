/**
 * Admin-only guard — JWT + DB role / geçiş dönemi env admin.
 * Client isAdmin bayrağına güvenilmez.
 */

import type { Response, NextFunction } from "express";
import type { AuthRequest } from "./authMiddleware.js";
import { getUserAccessProfile } from "../services/subscriptionAccessService.js";

export async function adminMiddleware(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const profile = await getUserAccessProfile(userId, req.user?.email ?? null);
    if (profile.status !== "ACTIVE") {
      res.status(403).json({ error: "Account is not active", code: "ACCOUNT_INACTIVE" });
      return;
    }
    if (!profile.isAdmin) {
      res.status(403).json({ error: "Admin access required", code: "ADMIN_REQUIRED" });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: "Failed to verify admin access" });
  }
}
