/**
 * Basit user-agent parse — ek dependency yok.
 * Desktop/mobile istemciler X-Client-Type header ile override edebilir.
 */

import type { ClientType } from "@prisma/client";

export type ParsedUserAgent = {
  browser: string | null;
  os: string | null;
  clientType: ClientType;
};

export function parseClientTypeHeader(raw: string | undefined | null): ClientType | null {
  if (!raw) return null;
  const v = raw.trim().toUpperCase();
  if (v === "WEB" || v === "MOBILE" || v === "DESKTOP") return v;
  return null;
}

export function parseUserAgent(
  ua: string | undefined | null,
  clientTypeHeader?: string | null
): ParsedUserAgent {
  const headerType = parseClientTypeHeader(clientTypeHeader);
  if (!ua || !ua.trim()) {
    return { browser: null, os: null, clientType: headerType ?? "UNKNOWN" };
  }

  const s = ua;

  let os: string | null = null;
  if (/Windows NT/i.test(s)) os = "Windows";
  else if (/Android/i.test(s)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(s)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(s)) os = "macOS";
  else if (/Linux/i.test(s)) os = "Linux";
  else if (/CrOS/i.test(s)) os = "ChromeOS";

  let browser: string | null = null;
  if (/Edg\//i.test(s)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(s)) browser = "Opera";
  else if (/Chrome\//i.test(s) && !/Edg\//i.test(s)) browser = "Chrome";
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) browser = "Safari";
  else if (/Firefox\//i.test(s)) browser = "Firefox";

  let clientType: ClientType = headerType ?? "WEB";
  if (!headerType) {
    if (/Electron/i.test(s) || /AktueryaDesktop/i.test(s)) clientType = "DESKTOP";
    else if (/Android|iPhone|iPad|iPod|Mobile/i.test(s)) clientType = "MOBILE";
    else clientType = "WEB";
  }

  return { browser, os, clientType };
}
