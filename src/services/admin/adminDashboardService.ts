/**
 * Admin dashboard aggregates — production DB'ye yazmaz, yalnızca okur.
 */

import { prisma } from "../../prisma/index.js";
import {
  SESSION_IDLE_TIMEOUT_MS,
  sessionActiveSeconds,
  effectiveSessionEndedAt,
} from "../session/userSessionService.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";

const CALC_TYPES = [
  "TRAFFIC_INJURY",
  "TRAFFIC_DEATH",
  "WORK_INJURY",
  "WORK_DEATH",
  "SGK_RECOURSE_INJURY",
  "SGK_RECOURSE_DEATH",
  "GUARANTEE_FUND_INJURY",
  "GUARANTEE_FUND_DEATH",
  "GUARANTEE_RECOURSE_INJURY",
  "MALPRACTICE_INJURY",
  "GUARANTEE_RECOURSE_DEATH",
  "MALPRACTICE_DEATH",
] as const;

const PAID_PLANS = new Set(["pro", "monthly", "yearly", "admin"]);

function startOfUtcDay(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s} sn`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins} dk`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours} sa ${rem} dk` : `${hours} sa`;
}

export async function getAdminDashboardSummary() {
  const now = new Date();
  const todayStart = startOfUtcDay(now);
  const activeWindowStart = new Date(now.getTime() - SESSION_IDLE_TIMEOUT_MS);

  const [
    totalUsers,
    activeAccounts,
    trialUsers,
    paidUsers,
    totalCalculations,
    draftCalculations,
    completedCalculations,
    todayCalculations,
    todayLogins,
    todaySessions,
    activeSessionsNow,
    firstSession,
    recentUsers,
    recentEvents,
    calcTypeGroups,
  ] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.user.count({ where: { deletedAt: null, status: "ACTIVE" } }),
    prisma.user.count({
      where: {
        deletedAt: null,
        subscriptions: { some: { isTrial: true } },
      },
    }),
    prisma.user.count({
      where: {
        deletedAt: null,
        subscriptions: {
          some: {
            isTrial: false,
            plan: { in: [...PAID_PLANS] },
            expiresAt: { gte: now },
          },
        },
      },
    }),
    prisma.savedCalculation.count(),
    prisma.savedCalculation.count({ where: { status: "DRAFT" } }),
    prisma.savedCalculation.count({ where: { status: "COMPLETED" } }),
    prisma.savedCalculation.count({ where: { createdAt: { gte: todayStart } } }),
    prisma.analyticsEvent.count({
      where: { type: AnalyticsEventType.LOGIN, occurredAt: { gte: todayStart } },
    }),
    prisma.userSession.count({ where: { startedAt: { gte: todayStart } } }),
    prisma.userSession.count({
      where: {
        endedAt: null,
        lastSeenAt: { gte: activeWindowStart },
      },
    }),
    prisma.userSession.findFirst({
      orderBy: { startedAt: "asc" },
      select: { startedAt: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        createdAt: true,
        subscriptions: {
          orderBy: { expiresAt: "desc" },
          take: 1,
          select: { plan: true, isTrial: true, expiresAt: true },
        },
      },
    }),
    prisma.analyticsEvent.findMany({
      orderBy: { occurredAt: "desc" },
      take: 15,
      select: {
        id: true,
        type: true,
        occurredAt: true,
        props: true,
        userId: true,
        user: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.savedCalculation.groupBy({
      by: ["calculationType"],
      _count: { _all: true },
    }),
  ]);

  // Average active duration from recent sessions (cap sample for performance)
  const sessionSample = await prisma.userSession.findMany({
    orderBy: { startedAt: "desc" },
    take: 200,
    select: { startedAt: true, lastSeenAt: true, endedAt: true },
  });
  const durations = sessionSample.map(sessionActiveSeconds);
  const avgActiveSeconds =
    durations.length > 0
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : 0;

  const typeCountMap = new Map(
    calcTypeGroups.map((g) => [g.calculationType, g._count._all])
  );
  const calculationTypeDistribution = CALC_TYPES.map((type) => ({
    calculationType: type,
    count: typeCountMap.get(type) ?? 0,
  }));

  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [weekCalcs, weekReports, weekSessions, cityGroups] = await Promise.all([
    prisma.savedCalculation.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.analyticsEvent.count({
      where: { type: AnalyticsEventType.REPORT_CREATED, occurredAt: { gte: todayStart } },
    }),
    prisma.userSession.findMany({
      where: { startedAt: { gte: weekAgo } },
      select: { userId: true, startedAt: true, geoCity: true },
    }),
    prisma.userSession.groupBy({
      by: ["geoCity"],
      where: { startedAt: { gte: weekAgo } },
      _count: { _all: true },
      orderBy: { _count: { geoCity: "desc" } },
      take: 8,
    }),
  ]);

  const weekUsersByDay = new Map<string, Set<string>>();
  const weekCalcsByDay = new Map<string, number>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    weekUsersByDay.set(key, new Set());
    weekCalcsByDay.set(key, 0);
  }
  for (const s of weekSessions) {
    const key = s.startedAt.toISOString().slice(0, 10);
    weekUsersByDay.get(key)?.add(s.userId);
  }
  const weekCalcRows = await prisma.savedCalculation.findMany({
    where: { createdAt: { gte: weekAgo } },
    select: { createdAt: true },
  });
  for (const c of weekCalcRows) {
    const key = c.createdAt.toISOString().slice(0, 10);
    if (weekCalcsByDay.has(key)) weekCalcsByDay.set(key, (weekCalcsByDay.get(key) ?? 0) + 1);
  }

  return {
    users: {
      total: totalUsers,
      activeAccounts,
      trial: trialUsers,
      paid: paidUsers,
      activeToday: new Set(
        weekSessions
          .filter((s) => s.startedAt >= todayStart)
          .map((s) => s.userId)
      ).size,
    },
    calculations: {
      total: totalCalculations,
      draft: draftCalculations,
      completed: completedCalculations,
      createdToday: todayCalculations,
      createdLast7Days: weekCalcs,
      reportsToday: weekReports,
      byType: calculationTypeDistribution,
    },
    sessions: {
      loginsToday: todayLogins,
      sessionsToday: todaySessions,
      activeNow: activeSessionsNow,
      averageActiveSeconds: avgActiveSeconds,
      averageActiveLabel: formatDurationSeconds(avgActiveSeconds),
      trackingSince: firstSession?.startedAt.toISOString() ?? null,
      idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
    },
    charts: {
      activeUsersLast7Days: [...weekUsersByDay.entries()].map(([date, set]) => ({
        date,
        count: set.size,
      })),
      calculationsLast7Days: [...weekCalcsByDay.entries()].map(([date, count]) => ({
        date,
        count,
      })),
      cities: cityGroups.map((g) => ({
        label: g.geoCity?.trim() || "Bilinmiyor",
        count: g._count._all,
      })),
    },
    recentUsers: recentUsers.map((u) => {
      const sub = u.subscriptions[0] ?? null;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        status: u.status,
        plan: sub?.plan ?? null,
        isTrial: sub?.isTrial ?? false,
        createdAt: u.createdAt.toISOString(),
      };
    }),
    recentActivities: recentEvents.map((e) => {
      const props =
        e.props && typeof e.props === "object" && !Array.isArray(e.props)
          ? (e.props as Record<string, unknown>)
          : {};
      const calculationType =
        typeof props.calculationType === "string" ? props.calculationType : null;
      return {
        id: e.id,
        type: e.type,
        occurredAt: e.occurredAt.toISOString(),
        userId: e.userId,
        userName: e.user?.name ?? null,
        userEmail: e.user?.email ?? null,
        calculationType,
      };
    }),
  };
}

export async function getAdminUserActivityBundle(
  userId: string,
  opts?: { sessionsLimit?: number; eventsLimit?: number; calcsLimit?: number }
) {
  const sessionsLimit = Math.min(50, Math.max(1, opts?.sessionsLimit ?? 20));
  const eventsLimit = Math.min(50, Math.max(1, opts?.eventsLimit ?? 30));
  const calcsLimit = Math.min(50, Math.max(1, opts?.calcsLimit ?? 30));

  const [sessions, events, calculations, sessionCount, calcCounts] = await Promise.all([
    prisma.userSession.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: sessionsLimit,
      select: {
        id: true,
        startedAt: true,
        lastSeenAt: true,
        endedAt: true,
        endReason: true,
        browser: true,
        os: true,
        clientType: true,
        geoCountry: true,
        geoRegion: true,
        geoCity: true,
      },
    }),
    prisma.analyticsEvent.findMany({
      where: { userId },
      orderBy: { occurredAt: "desc" },
      take: eventsLimit,
      select: {
        id: true,
        type: true,
        occurredAt: true,
        props: true,
      },
    }),
    prisma.savedCalculation.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      take: calcsLimit,
      select: {
        id: true,
        title: true,
        displayName: true,
        calculationType: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastOpenedAt: true,
      },
    }),
    prisma.userSession.count({ where: { userId } }),
    prisma.savedCalculation.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    }),
  ]);

  const allSessionsForDuration = await prisma.userSession.findMany({
    where: { userId },
    select: { startedAt: true, lastSeenAt: true, endedAt: true },
  });
  const totalActiveSeconds = allSessionsForDuration.reduce(
    (sum, s) => sum + sessionActiveSeconds(s),
    0
  );
  const avgSeconds =
    allSessionsForDuration.length > 0
      ? Math.round(totalActiveSeconds / allSessionsForDuration.length)
      : 0;

  const draftCount = calcCounts.find((c) => c.status === "DRAFT")?._count._all ?? 0;
  const completedCount =
    calcCounts.find((c) => c.status === "COMPLETED")?._count._all ?? 0;
  const totalCalcs = calcCounts.reduce((s, c) => s + c._count._all, 0);

  return {
    sessionStats: {
      totalSessions: sessionCount,
      totalActiveSeconds,
      totalActiveLabel: formatDurationSeconds(totalActiveSeconds),
      averageActiveSeconds: avgSeconds,
      averageActiveLabel: formatDurationSeconds(avgSeconds),
    },
    calculationStats: {
      total: totalCalcs,
      draft: draftCount,
      completed: completedCount,
    },
    sessions: sessions.map((s) => {
      const endedEffective = effectiveSessionEndedAt(s);
      const seconds = sessionActiveSeconds(s);
      const hasGeo = Boolean(s.geoCity || s.geoRegion || s.geoCountry);
      return {
        id: s.id,
        startedAt: s.startedAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        effectiveEndedAt: endedEffective?.toISOString() ?? null,
        endReason: s.endReason,
        durationSeconds: seconds,
        durationLabel: formatDurationSeconds(seconds),
        browser: s.browser,
        os: s.os,
        clientType: s.clientType,
        location: hasGeo
          ? [s.geoCity, s.geoRegion, s.geoCountry].filter(Boolean).join(", ")
          : null,
      };
    }),
    activities: events.map((e) => {
      const props =
        e.props && typeof e.props === "object" && !Array.isArray(e.props)
          ? (e.props as Record<string, unknown>)
          : {};
      return {
        id: e.id,
        type: e.type,
        occurredAt: e.occurredAt.toISOString(),
        calculationType:
          typeof props.calculationType === "string" ? props.calculationType : null,
      };
    }),
    calculations: calculations.map((c) => ({
      id: c.id,
      title: c.title,
      displayName: c.displayName,
      calculationType: c.calculationType,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      lastOpenedAt: c.lastOpenedAt?.toISOString() ?? null,
    })),
  };
}

export async function listAdminSubscriptions(query: {
  page?: number;
  pageSize?: number;
  plan?: string;
  isTrial?: boolean;
  active?: boolean;
}) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const now = new Date();

  const where: {
    plan?: string;
    isTrial?: boolean;
    expiresAt?: { gte?: Date; lt?: Date };
  } = {};
  if (query.plan) where.plan = query.plan;
  if (query.isTrial != null) where.isTrial = query.isTrial;
  if (query.active === true) where.expiresAt = { gte: now };
  if (query.active === false) where.expiresAt = { lt: now };

  const [total, rows] = await Promise.all([
    prisma.subscription.count({ where }),
    prisma.subscription.findMany({
      where,
      orderBy: { expiresAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: {
          select: { id: true, name: true, email: true, status: true, deletedAt: true },
        },
      },
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    items: rows
      .filter((r) => !r.user.deletedAt)
      .map((r) => {
        const msLeft = r.expiresAt.getTime() - now.getTime();
        const active = msLeft >= 0;
        return {
          id: r.id,
          userId: r.userId,
          userName: r.user.name,
          userEmail: r.user.email,
          userStatus: r.user.status,
          plan: r.plan,
          isTrial: r.isTrial,
          startsAt: r.startsAt.toISOString(),
          expiresAt: r.expiresAt.toISOString(),
          active,
          remainingMs: msLeft,
        };
      }),
  };
}
