import type { NotificationAudience, NotificationStatus, NotificationType } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import { getUserAccessProfile } from "../subscriptionAccessService.js";
import {
  audiencesForProfile,
  type NotificationAudienceName,
  type NotificationTypeName,
} from "./notificationDomain.js";

const PAGE_MAX = 50;

export type NotificationListItem = {
  id: string;
  title: string;
  summary: string;
  content: string;
  type: NotificationTypeName;
  audience: NotificationAudienceName;
  version: string | null;
  isCritical: boolean;
  publishedAt: string;
  linkPath: string | null;
  read: boolean;
};

async function visibleAudiences(userId: string, email?: string | null) {
  const profile = await getUserAccessProfile(userId, email);
  return audiencesForProfile({
    isAdmin: profile.isAdmin,
    role: profile.role,
    isTrial: profile.isTrial,
    plan: profile.isAdmin ? null : profile.plan,
    subscriptionActive: profile.isAdmin ? false : profile.subscriptionActive,
  });
}

function liveWhere(audiences: NotificationAudienceName[], now: Date) {
  return {
    status: "PUBLISHED" as NotificationStatus,
    publishedAt: { lte: now },
    audience: { in: audiences as NotificationAudience[] },
    recipientUserId: null,
  };
}

function userVisibleWhere(userId: string, audiences: NotificationAudienceName[], now: Date) {
  const published = {
    status: "PUBLISHED" as NotificationStatus,
    publishedAt: { lte: now },
  };
  if (audiences.length === 0) {
    return { ...published, recipientUserId: userId };
  }
  return {
    ...published,
    OR: [
      { recipientUserId: null, audience: { in: audiences as NotificationAudience[] } },
      { recipientUserId: userId },
    ],
  };
}

function toItem(
  row: {
    id: string;
    title: string;
    summary: string;
    content: string;
    type: NotificationType;
    audience: NotificationAudience;
    version: string | null;
    isCritical: boolean;
    publishedAt: Date | null;
    linkPath: string | null;
    reads: { id: string }[];
  }
): NotificationListItem {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    content: row.content,
    type: row.type,
    audience: row.audience,
    version: row.version,
    isCritical: row.isCritical,
    publishedAt: (row.publishedAt ?? new Date(0)).toISOString(),
    linkPath: row.linkPath,
    read: row.reads.length > 0,
  };
}

export async function listUserNotifications(params: {
  userId: string;
  email?: string | null;
  filter?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: NotificationListItem[]; total: number; page: number; pageSize: number; unreadCount: number }> {
  const audiences = await visibleAudiences(params.userId, params.email);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(PAGE_MAX, Math.max(1, params.pageSize ?? 20));
  const now = new Date();
  const where: Record<string, unknown> = userVisibleWhere(params.userId, audiences, now);
  if (params.filter === "unread") {
    where.reads = { none: { userId: params.userId } };
  } else if (params.filter === "UPDATE" || params.filter === "ANNOUNCEMENT" || params.filter === "IMPORTANT") {
    where.type = params.filter;
  }

  const [total, rows, unreadCount] = await Promise.all([
    prisma.notification.count({ where: where as never }),
    prisma.notification.findMany({
      where: where as never,
      orderBy: { publishedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { reads: { where: { userId: params.userId }, select: { id: true } } },
    }),
    countUnread(params.userId, audiences, now),
  ]);

  return {
    items: rows.map(toItem),
    total,
    page,
    pageSize,
    unreadCount,
  };
}

async function countUnread(userId: string, audiences: NotificationAudienceName[], now: Date) {
  return prisma.notification.count({
    where: {
      ...userVisibleWhere(userId, audiences, now),
      reads: { none: { userId } },
    },
  });
}

export async function getUnreadCount(userId: string, email?: string | null): Promise<number> {
  const audiences = await visibleAudiences(userId, email);
  return countUnread(userId, audiences, new Date());
}

export async function listCriticalBanners(userId: string, email?: string | null): Promise<NotificationListItem[]> {
  const audiences = await visibleAudiences(userId, email);
  if (audiences.length === 0) return [];
  const now = new Date();
  const rows = await prisma.notification.findMany({
    where: {
      ...liveWhere(audiences, now),
      type: "IMPORTANT",
      isCritical: true,
      reads: { none: { userId } },
      dismissals: { none: { userId } },
    },
    orderBy: { publishedAt: "desc" },
    take: 3,
    include: { reads: { where: { userId }, select: { id: true } } },
  });
  return rows.map(toItem);
}

async function assertVisible(userId: string, email: string | null | undefined, notificationId: string) {
  const audiences = await visibleAudiences(userId, email);
  return prisma.notification.findFirst({
    where: {
      id: notificationId,
      ...userVisibleWhere(userId, audiences, new Date()),
    },
    select: { id: true, type: true },
  });
}

export async function markNotificationRead(params: {
  userId: string;
  email?: string | null;
  notificationId: string;
  sessionId?: string | null;
  opened?: boolean;
}): Promise<{ ok: true } | { ok: false }> {
  const row = await assertVisible(params.userId, params.email, params.notificationId);
  if (!row) return { ok: false };
  await prisma.notificationRead.upsert({
    where: {
      notificationId_userId: {
        notificationId: params.notificationId,
        userId: params.userId,
      },
    },
    create: { notificationId: params.notificationId, userId: params.userId },
    update: {},
  });
  trackEventAsync({
    type: AnalyticsEventType.NOTIFICATION_MARKED_READ,
    userId: params.userId,
    sessionId: params.sessionId,
    props: { notificationId: params.notificationId, notificationType: row.type },
  });
  if (params.opened) {
    trackEventAsync({
      type: AnalyticsEventType.NOTIFICATION_OPENED,
      userId: params.userId,
      sessionId: params.sessionId,
      props: { notificationId: params.notificationId, notificationType: row.type },
    });
  }
  return { ok: true };
}

export async function markAllNotificationsRead(params: {
  userId: string;
  email?: string | null;
  sessionId?: string | null;
}): Promise<{ marked: number }> {
  const audiences = await visibleAudiences(params.userId, params.email);
  const rows = await prisma.notification.findMany({
    where: {
      ...userVisibleWhere(params.userId, audiences, new Date()),
      reads: { none: { userId: params.userId } },
    },
    select: { id: true },
  });
  if (rows.length === 0) return { marked: 0 };
  const result = await prisma.notificationRead.createMany({
    data: rows.map((r) => ({ notificationId: r.id, userId: params.userId })),
    skipDuplicates: true,
  });
  trackEventAsync({
    type: AnalyticsEventType.NOTIFICATION_MARKED_READ,
    userId: params.userId,
    sessionId: params.sessionId,
    props: { scope: "all", count: result.count },
  });
  return { marked: result.count };
}

export async function dismissNotification(params: {
  userId: string;
  email?: string | null;
  notificationId: string;
}): Promise<{ ok: true } | { ok: false }> {
  const row = await assertVisible(params.userId, params.email, params.notificationId);
  if (!row) return { ok: false };
  await prisma.notificationDismissal.upsert({
    where: {
      notificationId_userId: {
        notificationId: params.notificationId,
        userId: params.userId,
      },
    },
    create: { notificationId: params.notificationId, userId: params.userId },
    update: {},
  });
  return { ok: true };
}
