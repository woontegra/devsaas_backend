/**
 * Admin analytics aggregates — tarih aralıklı indexed query'ler.
 * DailyUserStats yok: düşük kullanıcı hacminde premature; index + range yeterli.
 */

import { prisma } from "../../prisma/index.js";
import {
  SESSION_IDLE_TIMEOUT_MS,
  sessionActiveSeconds,
} from "../session/userSessionService.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { formatDurationSeconds } from "./adminDashboardService.js";
import { PAID_SUBSCRIPTION_PLANS } from "../subscriptionPlans.js";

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

export type DateRangeInput = {
  from?: Date;
  to?: Date;
  preset?: "today" | "7d" | "30d" | "90d";
};

export function resolveDateRange(input: DateRangeInput): { from: Date; to: Date } {
  const to = input.to ?? new Date();
  if (input.from) return { from: input.from, to };
  const days =
    input.preset === "today"
      ? 0
      : input.preset === "90d"
        ? 90
        : input.preset === "30d"
          ? 30
          : 7;
  const from = new Date(to);
  if (days === 0) {
    from.setUTCHours(0, 0, 0, 0);
  } else {
    from.setUTCDate(from.getUTCDate() - days);
  }
  return { from, to };
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function emptyDaySeries(from: Date, to: Date): Map<string, number> {
  const map = new Map<string, number>();
  const cur = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  while (cur <= end) {
    map.set(dayKey(cur), 0);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return map;
}

export async function getUsageAnalytics(range: DateRangeInput) {
  const { from, to } = resolveDateRange(range);
  const activeWindowStart = new Date(Date.now() - SESSION_IDLE_TIMEOUT_MS);

  const [
    sessions,
    newUsers,
    calcUsers,
    loginEvents,
    allUsersInRange,
  ] = await Promise.all([
    prisma.userSession.findMany({
      where: { startedAt: { gte: from, lte: to } },
      select: {
        id: true,
        userId: true,
        startedAt: true,
        lastSeenAt: true,
        endedAt: true,
        clientType: true,
        browser: true,
        os: true,
        geoCity: true,
      },
    }),
    prisma.user.count({
      where: { deletedAt: null, createdAt: { gte: from, lte: to } },
    }),
    prisma.savedCalculation.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: { userId: true },
      distinct: ["userId"],
    }),
    prisma.analyticsEvent.findMany({
      where: {
        type: AnalyticsEventType.LOGIN,
        occurredAt: { gte: from, lte: to },
      },
      select: { userId: true, occurredAt: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, createdAt: { lt: from } },
      select: { id: true },
    }),
  ]);

  const uniqueSessionUsers = new Set(sessions.map((s) => s.userId));
  const calcUserSet = new Set(calcUsers.map((c) => c.userId));
  const returning = [...uniqueSessionUsers].filter((id) =>
    allUsersInRange.some((u) => u.id === id)
  ).length;

  const durations = sessions.map(sessionActiveSeconds);
  const totalActiveSeconds = durations.reduce((a, b) => a + b, 0);
  const avgActiveSeconds =
    durations.length > 0 ? Math.round(totalActiveSeconds / durations.length) : 0;
  const perUserSeconds =
    uniqueSessionUsers.size > 0
      ? Math.round(totalActiveSeconds / uniqueSessionUsers.size)
      : 0;

  const activeNow = await prisma.userSession.count({
    where: { endedAt: null, lastSeenAt: { gte: activeWindowStart } },
  });

  const byDayUsers = emptyDaySeries(from, to);
  const byDaySessions = emptyDaySeries(from, to);
  const usersPerDay = new Map<string, Set<string>>();
  for (const s of sessions) {
    const k = dayKey(s.startedAt);
    byDaySessions.set(k, (byDaySessions.get(k) ?? 0) + 1);
    if (!usersPerDay.has(k)) usersPerDay.set(k, new Set());
    usersPerDay.get(k)!.add(s.userId);
  }
  for (const [k, set] of usersPerDay) byDayUsers.set(k, set.size);

  const hourDist = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
  for (const s of sessions) {
    const h = s.startedAt.getUTCHours();
    hourDist[h]!.count += 1;
  }

  const countMap = (key: string | null) => key?.trim() || "Bilinmiyor";
  const deviceMap = new Map<string, number>();
  const browserMap = new Map<string, number>();
  const osMap = new Map<string, number>();
  for (const s of sessions) {
    const d = countMap(s.clientType);
    const b = countMap(s.browser);
    const o = countMap(s.os);
    deviceMap.set(d, (deviceMap.get(d) ?? 0) + 1);
    browserMap.set(b, (browserMap.get(b) ?? 0) + 1);
    osMap.set(o, (osMap.get(o) ?? 0) + 1);
  }

  // Top users by session count
  const userAgg = new Map<
    string,
    { sessions: number; seconds: number; lastStart: Date; calcs: number; city: string | null }
  >();
  for (const s of sessions) {
    const cur = userAgg.get(s.userId) ?? {
      sessions: 0,
      seconds: 0,
      lastStart: s.startedAt,
      calcs: 0,
      city: s.geoCity,
    };
    cur.sessions += 1;
    cur.seconds += sessionActiveSeconds(s);
    if (s.startedAt > cur.lastStart) {
      cur.lastStart = s.startedAt;
      cur.city = s.geoCity;
    }
    userAgg.set(s.userId, cur);
  }

  const calcCounts = await prisma.savedCalculation.groupBy({
    by: ["userId"],
    where: { createdAt: { gte: from, lte: to } },
    _count: { _all: true },
  });
  for (const c of calcCounts) {
    const cur = userAgg.get(c.userId);
    if (cur) cur.calcs = c._count._all;
  }

  const topIds = [...userAgg.entries()]
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .slice(0, 20)
    .map(([id]) => id);
  const topUsers = await prisma.user.findMany({
    where: { id: { in: topIds } },
    select: { id: true, name: true, email: true },
  });
  const topById = new Map(topUsers.map((u) => [u.id, u]));

  const usersWithoutCalc = [...uniqueSessionUsers].filter((id) => !calcUserSet.has(id)).length;

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    kpis: {
      activeUsers: uniqueSessionUsers.size,
      totalSessions: sessions.length,
      averageActiveSeconds: avgActiveSeconds,
      averageActiveLabel: formatDurationSeconds(avgActiveSeconds),
      totalActiveSeconds,
      totalActiveLabel: formatDurationSeconds(totalActiveSeconds),
      perUserAverageSeconds: perUserSeconds,
      perUserAverageLabel: formatDurationSeconds(perUserSeconds),
      newUsers,
      returningUsers: returning,
      usersWithCalculation: calcUserSet.size,
      usersWithoutCalculation: usersWithoutCalc,
      activeNow,
      uniqueLogins: new Set(loginEvents.map((e) => e.userId).filter(Boolean)).size,
    },
    series: {
      activeUsersByDay: [...byDayUsers.entries()].map(([date, count]) => ({ date, count })),
      sessionsByDay: [...byDaySessions.entries()].map(([date, count]) => ({ date, count })),
      hourDistribution: hourDist,
    },
    distributions: {
      device: [...deviceMap.entries()].map(([label, count]) => ({ label, count })),
      browser: [...browserMap.entries()].map(([label, count]) => ({ label, count })),
      os: [...osMap.entries()].map(([label, count]) => ({ label, count })),
    },
    topUsers: topIds.map((id) => {
      const u = topById.get(id);
      const a = userAgg.get(id)!;
      return {
        id,
        name: u?.name ?? null,
        email: u?.email ?? "—",
        sessions: a.sessions,
        activeSeconds: a.seconds,
        activeLabel: formatDurationSeconds(a.seconds),
        lastLoginAt: a.lastStart.toISOString(),
        calculations: a.calcs,
        city: a.city || "Bilinmiyor",
      };
    }),
  };
}

export async function getCalculationAnalytics(range: DateRangeInput) {
  const { from, to } = resolveDateRange(range);

  const [calcs, deletedEvents, reportEvents, stepEvents, activityEvents] = await Promise.all([
    prisma.savedCalculation.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: {
        id: true,
        userId: true,
        calculationType: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.analyticsEvent.count({
      where: {
        type: AnalyticsEventType.CALCULATION_DELETED,
        occurredAt: { gte: from, lte: to },
      },
    }),
    prisma.analyticsEvent.count({
      where: {
        type: AnalyticsEventType.REPORT_CREATED,
        occurredAt: { gte: from, lte: to },
      },
    }),
    prisma.analyticsEvent.findMany({
      where: {
        type: {
          in: [
            AnalyticsEventType.STEP_OPENED,
            AnalyticsEventType.STEP_COMPLETED,
            AnalyticsEventType.STEP_VALIDATION_FAILED,
          ],
        },
        occurredAt: { gte: from, lte: to },
      },
      select: { type: true, props: true },
      take: 5000,
    }),
    /* Kullanıcı bazlı: yapılan hesaplar ("Hesapla") ve alınan raporlar */
    prisma.analyticsEvent.findMany({
      where: {
        type: { in: [AnalyticsEventType.CALCULATION_RUN, AnalyticsEventType.REPORT_CREATED] },
        occurredAt: { gte: from, lte: to },
        userId: { not: null },
      },
      select: { type: true, props: true, userId: true, occurredAt: true },
      orderBy: { occurredAt: "desc" },
      take: 20000,
    }),
  ]);

  const propsOf = (p: unknown): Record<string, unknown> =>
    p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
  const activities = activityEvents.map((e) => {
    const props = propsOf(e.props);
    return {
      userId: e.userId as string,
      kind: e.type === AnalyticsEventType.CALCULATION_RUN ? ("RUN" as const) : ("REPORT" as const),
      calculationType: typeof props.calculationType === "string" ? props.calculationType : "",
      format: typeof props.format === "string" ? props.format : null,
      at: e.occurredAt,
    };
  });
  const runs = activities.filter((a) => a.kind === "RUN");

  const userIds = [...new Set(activities.map((a) => a.userId))];
  const [users, subs] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true, role: true },
    }),
    prisma.subscription.findMany({
      where: { userId: { in: userIds } },
      orderBy: { expiresAt: "desc" },
      select: { userId: true, isTrial: true },
    }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const trialByUser = new Map<string, boolean>();
  for (const s of subs) if (!trialByUser.has(s.userId)) trialByUser.set(s.userId, s.isTrial);

  const byUser = userIds
    .map((id) => {
      const mine = activities.filter((a) => a.userId === id);
      const myRuns = mine.filter((a) => a.kind === "RUN");
      const typeCounts: Record<string, number> = {};
      for (const r of myRuns) typeCounts[r.calculationType] = (typeCounts[r.calculationType] ?? 0) + 1;
      const u = userById.get(id);
      return {
        userId: id,
        name: u?.name ?? null,
        email: u?.email ?? "Silinmiş kullanıcı",
        isAdmin: u?.role === "ADMIN",
        isTrial: trialByUser.get(id) ?? null,
        runs: myRuns.length,
        reports: mine.length - myRuns.length,
        byType: typeCounts,
        lastAt: mine[0]?.at.toISOString() ?? null,
        activities: mine.slice(0, 300).map((a) => ({
          kind: a.kind,
          calculationType: a.calculationType,
          format: a.format,
          at: a.at.toISOString(),
        })),
      };
    })
    .sort((a, b) => b.runs - a.runs || b.reports - a.reports);

  const byType = [...CALC_TYPES, "DENKLESTIRICI", "GUARANTEE_FUND_RECOURSE"].map((type) => {
    const rows = calcs.filter((c) => c.calculationType === type);
    const typeRuns = runs.filter((r) => r.calculationType === type);
    const completed = rows.filter((c) => c.status === "COMPLETED").length;
    const draft = rows.filter((c) => c.status === "DRAFT").length;
    const uniqueUsers = new Set(rows.map((r) => r.userId)).size;
    return {
      calculationType: type,
      runs: typeRuns.length,
      runUsers: new Set(typeRuns.map((r) => r.userId)).size,
      reports: activities.filter((a) => a.kind === "REPORT" && a.calculationType === type).length,
      created: rows.length,
      completed,
      draft,
      uniqueUsers,
      completionRate: rows.length ? Math.round((completed / rows.length) * 1000) / 10 : 0,
    };
  });

  const byDay = emptyDaySeries(from, to);
  /* Günlük trend: yapılan hesaplar */
  for (const r of runs) {
    const k = dayKey(r.at);
    if (byDay.has(k)) byDay.set(k, (byDay.get(k) ?? 0) + 1);
  }

  const stepOpen = new Map<string, number>();
  const stepFail = new Map<string, number>();
  for (const e of stepEvents) {
    const props =
      e.props && typeof e.props === "object" && !Array.isArray(e.props)
        ? (e.props as Record<string, unknown>)
        : {};
    const step =
      typeof props.stepId === "string"
        ? props.stepId
        : typeof props.stepKey === "string"
          ? props.stepKey
          : "unknown";
    const type =
      typeof props.calculationType === "string" ? props.calculationType : "";
    const key = type ? `${type}:${step}` : step;
    if (e.type === AnalyticsEventType.STEP_OPENED) {
      stepOpen.set(key, (stepOpen.get(key) ?? 0) + 1);
    }
    if (e.type === AnalyticsEventType.STEP_VALIDATION_FAILED) {
      stepFail.set(key, (stepFail.get(key) ?? 0) + 1);
    }
  }

  const topSteps = (map: Map<string, number>) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([key, count]) => ({ key, count }));

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    totals: {
      runs: runs.length,
      runUsers: new Set(runs.map((r) => r.userId)).size,
      created: calcs.length,
      completed: calcs.filter((c) => c.status === "COMPLETED").length,
      draft: calcs.filter((c) => c.status === "DRAFT").length,
      deleted: deletedEvents,
      reports: reportEvents,
      uniqueUsers: new Set(calcs.map((c) => c.userId)).size,
      completionRate: calcs.length
        ? Math.round(
            (calcs.filter((c) => c.status === "COMPLETED").length / calcs.length) * 1000
          ) / 10
        : 0,
    },
    byType,
    trendByDay: [...byDay.entries()].map(([date, count]) => ({ date, count })),
    steps: {
      mostOpened: topSteps(stepOpen),
      mostValidationFailed: topSteps(stepFail),
    },
    byUser,
  };
}

export async function listAdminSessions(query: {
  page?: number;
  pageSize?: number;
  from?: Date;
  to?: Date;
  activeOnly?: boolean;
  userId?: string;
}) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const activeWindowStart = new Date(Date.now() - SESSION_IDLE_TIMEOUT_MS);

  const where: import("@prisma/client").Prisma.UserSessionWhereInput = {};
  if (query.userId) where.userId = query.userId;
  if (query.from || query.to) {
    where.startedAt = {};
    if (query.from) where.startedAt.gte = query.from;
    if (query.to) where.startedAt.lte = query.to;
  }
  if (query.activeOnly) {
    where.endedAt = null;
    where.lastSeenAt = { gte: activeWindowStart };
  }

  const [total, rows] = await Promise.all([
    prisma.userSession.count({ where }),
    prisma.userSession.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        userId: true,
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
        user: { select: { name: true, email: true } },
      },
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    items: rows.map((s) => {
      const seconds = sessionActiveSeconds(s);
      const isActive = !s.endedAt && s.lastSeenAt >= activeWindowStart;
      return {
        id: s.id,
        userId: s.userId,
        userName: s.user.name,
        userEmail: s.user.email,
        startedAt: s.startedAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        endReason: s.endReason,
        durationSeconds: seconds,
        durationLabel: formatDurationSeconds(seconds),
        active: isActive,
        city: s.geoCity || "Bilinmiyor",
        region: s.geoRegion || null,
        country: s.geoCountry || "Bilinmiyor",
        browser: s.browser || "Bilinmiyor",
        os: s.os || "Bilinmiyor",
        clientType: s.clientType,
      };
    }),
  };
}

export async function getGeoAnalytics(range: DateRangeInput) {
  const { from, to } = resolveDateRange(range);
  const sessions = await prisma.userSession.findMany({
    where: { startedAt: { gte: from, lte: to } },
    select: {
      userId: true,
      geoCountry: true,
      geoCity: true,
    },
  });

  const calcs = await prisma.savedCalculation.findMany({
    where: { createdAt: { gte: from, lte: to } },
    select: { userId: true },
  });
  const calcByUser = new Map<string, number>();
  for (const c of calcs) {
    calcByUser.set(c.userId, (calcByUser.get(c.userId) ?? 0) + 1);
  }

  type Bucket = { sessions: number; users: Set<string>; calculations: number };
  const countries = new Map<string, Bucket>();
  const cities = new Map<string, Bucket>();

  const bump = (map: Map<string, Bucket>, key: string, userId: string) => {
    const cur = map.get(key) ?? { sessions: 0, users: new Set(), calculations: 0 };
    cur.sessions += 1;
    cur.users.add(userId);
    map.set(key, cur);
  };

  for (const s of sessions) {
    bump(countries, s.geoCountry?.trim() || "Bilinmiyor", s.userId);
    bump(cities, s.geoCity?.trim() || "Bilinmiyor", s.userId);
  }

  for (const [, bucket] of cities) {
    let calcsSum = 0;
    for (const uid of bucket.users) calcsSum += calcByUser.get(uid) ?? 0;
    bucket.calculations = calcsSum;
  }
  for (const [, bucket] of countries) {
    let calcsSum = 0;
    for (const uid of bucket.users) calcsSum += calcByUser.get(uid) ?? 0;
    bucket.calculations = calcsSum;
  }

  const serialize = (map: Map<string, Bucket>) =>
    [...map.entries()]
      .map(([label, b]) => ({
        label,
        sessions: b.sessions,
        users: b.users.size,
        calculations: b.calculations,
      }))
      .sort((a, b) => b.sessions - a.sessions);

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    countries: serialize(countries),
    cities: serialize(cities),
  };
}

export async function listAdminAuditLogs(query: {
  page?: number;
  pageSize?: number;
  action?: string;
  adminUserId?: string;
  from?: Date;
  to?: Date;
}) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 30));
  const where: import("@prisma/client").Prisma.AdminAuditLogWhereInput = {};
  if (query.action) where.action = query.action;
  if (query.adminUserId) where.adminUserId = query.adminUserId;
  if (query.from || query.to) {
    where.occurredAt = {};
    if (query.from) where.occurredAt.gte = query.from;
    if (query.to) where.occurredAt.lte = query.to;
  }

  const [total, rows] = await Promise.all([
    prisma.adminAuditLog.count({ where }),
    prisma.adminAuditLog.findMany({
      where,
      orderBy: { occurredAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        targetType: true,
        targetId: true,
        occurredAt: true,
        metadata: true,
        adminUserId: true,
        admin: { select: { email: true, name: true } },
      },
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    items: rows.map((r) => {
      const meta =
        r.metadata && typeof r.metadata === "object" && !Array.isArray(r.metadata)
          ? (r.metadata as Record<string, unknown>)
          : {};
      const safeMeta: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(meta)) {
        if (/password|token|snapshot|hash/i.test(k)) continue;
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          safeMeta[k] = v;
        } else if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
          safeMeta[k] = v;
        }
      }
      return {
        id: r.id,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        occurredAt: r.occurredAt.toISOString(),
        adminUserId: r.adminUserId,
        adminEmail: r.admin.email,
        adminName: r.admin.name,
        metadataSummary: safeMeta,
      };
    }),
  };
}

export { PAID_SUBSCRIPTION_PLANS };
