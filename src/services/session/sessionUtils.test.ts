import { describe, expect, it } from "vitest";
import { parseUserAgent, parseClientTypeHeader } from "./userAgent.js";
import { isPrivateOrLocalIp, extractRequestIp } from "./geoLookup.js";
import { SESSION_IDLE_TIMEOUT_MS, sessionActiveSeconds } from "./userSessionService.js";

describe("parseUserAgent", () => {
  it("detects Chrome on Windows as WEB", () => {
    const r = parseUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    );
    expect(r.browser).toBe("Chrome");
    expect(r.os).toBe("Windows");
    expect(r.clientType).toBe("WEB");
  });

  it("respects X-Client-Type override", () => {
    const r = parseUserAgent("Mozilla/5.0 ... Chrome/120", "DESKTOP");
    expect(r.clientType).toBe("DESKTOP");
  });

  it("parses client type header", () => {
    expect(parseClientTypeHeader("mobile")).toBe("MOBILE");
    expect(parseClientTypeHeader("nope")).toBeNull();
  });
});

describe("geo / IP helpers", () => {
  it("treats private IPs as non-lookup", () => {
    expect(isPrivateOrLocalIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrLocalIp("192.168.1.1")).toBe(true);
    expect(isPrivateOrLocalIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrLocalIp("8.8.8.8")).toBe(false);
  });

  it("extracts first X-Forwarded-For hop", () => {
    const ip = extractRequestIp({
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
    });
    expect(ip).toBe("203.0.113.10");
  });
});

describe("sessionActiveSeconds", () => {
  it("uses lastSeenAt when not ended", () => {
    const startedAt = new Date("2026-01-01T10:00:00.000Z");
    const lastSeenAt = new Date("2026-01-01T10:10:00.000Z");
    expect(
      sessionActiveSeconds({ startedAt, lastSeenAt, endedAt: null })
    ).toBe(600);
  });

  it("exports idle timeout constant", () => {
    expect(SESSION_IDLE_TIMEOUT_MS).toBe(15 * 60 * 1000);
  });
});
