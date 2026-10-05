/**
 * Admin self-lockout koruması — tek aktif admin'i kilitlemeyi engeller.
 */

import { prisma } from "../../prisma/index.js";
import { resolveIsAdmin } from "../subscriptionAccessService.js";
import { AdminServiceError } from "./adminErrors.js";

export async function countActiveAdmins(): Promise<number> {
  const dbAdmins = await prisma.user.count({
    where: { deletedAt: null, status: "ACTIVE", role: "ADMIN" },
  });

  const envRaw = process.env.ADMIN_USER_EMAILS ?? "";
  const envEmails = envRaw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (envEmails.length === 0) return dbAdmins;

  const envUsers = await prisma.user.findMany({
    where: {
      deletedAt: null,
      status: "ACTIVE",
      email: { in: envEmails, mode: "insensitive" },
      role: { not: "ADMIN" },
    },
    select: { id: true },
  });

  return dbAdmins + envUsers.length;
}

export async function assertCanDemoteOrDeactivateAdmin(params: {
  actorUserId: string;
  targetUserId: string;
  nextRole?: "USER" | "ADMIN";
  nextStatus?: "ACTIVE" | "PASSIVE" | "SUSPENDED";
}): Promise<void> {
  const target = await prisma.user.findFirst({
    where: { id: params.targetUserId, deletedAt: null },
    select: { id: true, email: true, role: true, status: true },
  });
  if (!target) {
    throw new AdminServiceError("Kullanıcı bulunamadı.", 404, "NOT_FOUND");
  }

  const targetIsAdmin = resolveIsAdmin({ role: target.role, email: target.email });
  if (!targetIsAdmin) return;

  const willDemote =
    params.nextRole === "USER" ||
    (params.nextStatus != null && params.nextStatus !== "ACTIVE");

  if (!willDemote) return;

  // Kendi hesabını demote/deactivate: her zaman engelle
  if (params.actorUserId === params.targetUserId) {
    throw new AdminServiceError(
      "Kendi admin hesabınızı pasife alamaz veya rolünü düşüremezsiniz.",
      403,
      "SELF_LOCKOUT_PREVENTED"
    );
  }

  const activeAdmins = await countActiveAdmins();
  if (activeAdmins <= 1) {
    throw new AdminServiceError(
      "Sistemdeki son aktif admin pasife alınamaz veya rolü düşürülemez.",
      403,
      "LAST_ADMIN_PROTECTED"
    );
  }
}
