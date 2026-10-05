/**
 * User session lifecycle — login / heartbeat / logout / idle timeout.
 */

import type { SessionEndReason } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";
import { extractRequestIp, lookupGeoByIp } from "./geoLookup.js";
import { parseUserAgent } from "./userAgent.js";

/** Heartbeat gelmezse oturum admin sorgularında "bitmiş" kabul edilir (ms) */
export const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

export type RequestLike = {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
};

export async function startUserSession(params: {
  userId: string;
  req: RequestLike;
}): Promise<{ sessionId: string }> {
  const ip = extractRequestIp(params.req);
  const uaHeader = params.req.headers["user-agent"];
  const ua = typeof uaHeader === "string" ? uaHeader : null;
  const clientHeader = params.req.headers["x-client-type"];
  const clientTypeRaw = typeof clientHeader === "string" ? clientHeader : null;
  const parsed = parseUserAgent(ua, clientTypeRaw);
  const geo = await lookupGeoByIp(ip);
  const now = new Date();

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { firstLoginAt: true },
  });

  await prisma.user.update({
    where: { id: params.userId },
    data: {
      firstLoginAt: user?.firstLoginAt ?? now,
      lastLoginAt: now,
      lastSeenAt: now,
    },
  });

  const session = await prisma.userSession.create({
    data: {
      userId: params.userId,
      startedAt: now,
      lastSeenAt: now,
      ip,
      userAgent: ua,
      browser: parsed.browser,
      os: parsed.os,
      clientType: parsed.clientType,
      geoCountry: geo.country,
      geoRegion: geo.region,
      geoCity: geo.city,
    },
  });

  trackEventAsync({
    type: AnalyticsEventType.LOGIN,
    userId: params.userId,
    sessionId: session.id,
    props: { clientType: parsed.clientType, browser: parsed.browser, os: parsed.os },
  });
  trackEventAsync({
    type: AnalyticsEventType.SESSION_START,
    userId: params.userId,
    sessionId: session.id,
    props: { clientType: parsed.clientType },
  });

  return { sessionId: session.id };
}

export async function heartbeatSession(params: {
  userId: string;
  sessionId: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const session = await prisma.userSession.findFirst({
    where: { id: params.sessionId, userId: params.userId },
  });
  if (!session) return { ok: false, reason: "SESSION_NOT_FOUND" };
  if (session.endedAt) return { ok: false, reason: "SESSION_ENDED" };

  const now = new Date();
  const idleMs = now.getTime() - session.lastSeenAt.getTime();
  if (idleMs > SESSION_IDLE_TIMEOUT_MS) {
    await endUserSession({
      userId: params.userId,
      sessionId: params.sessionId,
      reason: "TIMEOUT",
    });
    return { ok: false, reason: "SESSION_TIMEOUT" };
  }

  await prisma.$transaction([
    prisma.userSession.update({
      where: { id: session.id },
      data: { lastSeenAt: now },
    }),
    prisma.user.update({
      where: { id: params.userId },
      data: { lastSeenAt: now },
    }),
  ]);

  return { ok: true };
}

export async function endUserSession(params: {
  userId: string;
  sessionId: string;
  reason: SessionEndReason;
}): Promise<{ ok: boolean }> {
  const session = await prisma.userSession.findFirst({
    where: { id: params.sessionId, userId: params.userId },
  });
  if (!session) return { ok: false };
  if (session.endedAt) return { ok: true };

  const now = new Date();
  await prisma.userSession.update({
    where: { id: session.id },
    data: { endedAt: now, endReason: params.reason, lastSeenAt: now },
  });

  trackEventAsync({
    type: params.reason === "LOGOUT" ? AnalyticsEventType.LOGOUT : AnalyticsEventType.SESSION_END,
    userId: params.userId,
    sessionId: session.id,
    props: { endReason: params.reason },
  });
  if (params.reason === "LOGOUT") {
    trackEventAsync({
      type: AnalyticsEventType.SESSION_END,
      userId: params.userId,
      sessionId: session.id,
      props: { endReason: params.reason },
    });
  }

  return { ok: true };
}

/** Admin metrikleri için: endedAt yok ama idle timeout aşıldıysa efektif bitiş = lastSeenAt */
export function effectiveSessionEndedAt(session: {
  endedAt: Date | null;
  lastSeenAt: Date;
  startedAt: Date;
}): Date | null {
  if (session.endedAt) return session.endedAt;
  if (Date.now() - session.lastSeenAt.getTime() > SESSION_IDLE_TIMEOUT_MS) {
    return session.lastSeenAt;
  }
  return null;
}

export function sessionActiveSeconds(session: {
  endedAt: Date | null;
  lastSeenAt: Date;
  startedAt: Date;
}): number {
  const end = effectiveSessionEndedAt(session) ?? session.lastSeenAt;
  const ms = Math.max(0, end.getTime() - session.startedAt.getTime());
  return Math.round(ms / 1000);
}
