import type { NotificationAudience, NotificationStatus, NotificationType, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AdminServiceError } from "../admin/adminErrors.js";
import {
  isNotificationAudience,
  isNotificationType,
  sanitizeNotificationText,
  type NotificationAudienceName,
  type NotificationStatusName,
  type NotificationTypeName,
} from "./notificationDomain.js";

export type AdminNotificationInput = {
  title?: unknown;
  summary?: unknown;
  content?: unknown;
  type?: unknown;
  audience?: unknown;
  version?: unknown;
  isCritical?: unknown;
  publishedAt?: unknown;
  publish?: boolean;
};

function parsePublishedAt(raw: unknown): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    throw new AdminServiceError("Yayın tarihi geçersiz.", 400, "INVALID_PUBLISHED_AT");
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new AdminServiceError("Yayın tarihi geçersiz.", 400, "INVALID_PUBLISHED_AT");
  }
  return d;
}

function requireFields(input: AdminNotificationInput) {
  const title = sanitizeNotificationText(input.title, 160);
  const summary = sanitizeNotificationText(input.summary, 400);
  const content = sanitizeNotificationText(input.content, 8000);
  if (!title || !summary || !content) {
    const missing = [
      !title ? "başlık" : null,
      !summary ? "kısa açıklama" : null,
      !content ? "detay" : null,
    ].filter(Boolean);
    throw new AdminServiceError(
      `Zorunlu alan boş: ${missing.join(", ")}.`,
      400,
      "NOTIFICATION_FIELDS_REQUIRED"
    );
  }
  if (!isNotificationType(input.type) || !isNotificationAudience(input.audience)) {
    throw new AdminServiceError("Tür veya hedef kitle geçersiz.", 400, "NOTIFICATION_ENUM_INVALID");
  }
  const versionRaw = sanitizeNotificationText(input.version, 32);
  const isCritical = input.isCritical === true && input.type === "IMPORTANT";
  return {
    title,
    summary,
    content,
    type: input.type as NotificationType,
    audience: input.audience as NotificationAudience,
    version: versionRaw || null,
    isCritical,
  };
}

function toAdminItem(row: {
  id: string;
  title: string;
  summary: string;
  content: string;
  type: NotificationType;
  audience: NotificationAudience;
  version: string | null;
  isCritical: boolean;
  status: NotificationStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    content: row.content,
    type: row.type as NotificationTypeName,
    audience: row.audience as NotificationAudienceName,
    version: row.version,
    isCritical: row.isCritical,
    status: row.status as NotificationStatusName,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAdminNotifications(params: { page?: number; pageSize?: number; status?: string }) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const where: Prisma.NotificationWhereInput = { recipientUserId: null };
  if (params.status === "DRAFT" || params.status === "PUBLISHED" || params.status === "INACTIVE") {
    where.status = params.status;
  }
  const [total, items] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { total, page, pageSize, items: items.map(toAdminItem) };
}

export async function getAdminNotification(id: string) {
  const row = await prisma.notification.findUnique({ where: { id } });
  if (!row) throw new AdminServiceError("Bildirim bulunamadı.", 404, "NOTIFICATION_NOT_FOUND");
  return toAdminItem(row);
}

export async function createAdminNotification(input: AdminNotificationInput, createdById: string) {
  const fields = requireFields(input);
  const publish = input.publish === true;
  const scheduled = parsePublishedAt(input.publishedAt);
  const publishedAt = publish ? scheduled ?? new Date() : scheduled ?? null;
  const row = await prisma.notification.create({
    data: {
      ...fields,
      status: publish ? "PUBLISHED" : "DRAFT",
      publishedAt,
      createdById,
    },
  });
  return toAdminItem(row);
}

export async function updateAdminNotification(id: string, input: AdminNotificationInput) {
  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing) throw new AdminServiceError("Bildirim bulunamadı.", 404, "NOTIFICATION_NOT_FOUND");
  if (existing.status === "INACTIVE") {
    throw new AdminServiceError("Pasif bildirim düzenlenemez.", 409, "NOTIFICATION_INACTIVE");
  }
  const fields = requireFields({
    title: input.title ?? existing.title,
    summary: input.summary ?? existing.summary,
    content: input.content ?? existing.content,
    type: input.type ?? existing.type,
    audience: input.audience ?? existing.audience,
    version: input.version === undefined ? existing.version : input.version,
    isCritical: input.isCritical === undefined ? existing.isCritical : input.isCritical,
  });
  const scheduled = parsePublishedAt(input.publishedAt);
  const publish = input.publish === true;
  const row = await prisma.notification.update({
    where: { id },
    data: {
      ...fields,
      ...(scheduled !== undefined ? { publishedAt: scheduled } : {}),
      ...(publish
        ? {
            status: "PUBLISHED",
            publishedAt: scheduled === undefined ? existing.publishedAt ?? new Date() : scheduled ?? new Date(),
          }
        : {}),
    },
  });
  return toAdminItem(row);
}

export async function publishAdminNotification(id: string) {
  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing) throw new AdminServiceError("Bildirim bulunamadı.", 404, "NOTIFICATION_NOT_FOUND");
  const row = await prisma.notification.update({
    where: { id },
    data: {
      status: "PUBLISHED",
      publishedAt: existing.publishedAt && existing.publishedAt.getTime() > Date.now() ? existing.publishedAt : new Date(),
    },
  });
  return toAdminItem(row);
}

export async function deactivateAdminNotification(id: string) {
  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing) throw new AdminServiceError("Bildirim bulunamadı.", 404, "NOTIFICATION_NOT_FOUND");
  const row = await prisma.notification.update({
    where: { id },
    data: { status: "INACTIVE" },
  });
  return toAdminItem(row);
}
