import { describe, expect, it } from "vitest";
import {
  audiencesForProfile,
  formatUnreadBadge,
  isLivePublished,
  matchesNotificationAudience,
  sanitizeNotificationText,
  type AudienceProfile,
} from "./notificationDomain.js";

const trial: AudienceProfile = {
  isAdmin: false,
  role: "USER",
  isTrial: true,
  plan: "monthly",
  subscriptionActive: true,
};

const paid: AudienceProfile = {
  isAdmin: false,
  role: "USER",
  isTrial: false,
  plan: "yearly",
  subscriptionActive: true,
};

const admin: AudienceProfile = {
  isAdmin: true,
  role: "ADMIN",
  isTrial: false,
  plan: "admin",
  subscriptionActive: true,
};

describe("notification audience", () => {
  it("ALL reaches trial and paid, not admin", () => {
    expect(matchesNotificationAudience("ALL", trial)).toBe(true);
    expect(matchesNotificationAudience("ALL", paid)).toBe(true);
    expect(matchesNotificationAudience("ALL", admin)).toBe(false);
  });

  it("TRIAL is hidden from paid and admin", () => {
    expect(matchesNotificationAudience("TRIAL", trial)).toBe(true);
    expect(matchesNotificationAudience("TRIAL", paid)).toBe(false);
    expect(audiencesForProfile(admin)).toEqual([]);
  });

  it("PAID is hidden from trial", () => {
    expect(matchesNotificationAudience("PAID", paid)).toBe(true);
    expect(matchesNotificationAudience("PAID", trial)).toBe(false);
  });

  it("expired trial is not TRIAL or PAID", () => {
    const expired = { ...trial, subscriptionActive: false };
    expect(audiencesForProfile(expired)).toEqual(["ALL"]);
  });
});

describe("notification visibility", () => {
  const now = new Date("2026-10-04T12:00:00.000Z");

  it("draft, inactive and future publish are hidden", () => {
    expect(isLivePublished({ status: "DRAFT", publishedAt: now, now })).toBe(false);
    expect(isLivePublished({ status: "INACTIVE", publishedAt: now, now })).toBe(false);
    expect(
      isLivePublished({
        status: "PUBLISHED",
        publishedAt: new Date("2026-10-05T00:00:00.000Z"),
        now,
      })
    ).toBe(false);
    expect(isLivePublished({ status: "PUBLISHED", publishedAt: null, now })).toBe(false);
  });

  it("published in the past is live", () => {
    expect(
      isLivePublished({
        status: "PUBLISHED",
        publishedAt: new Date("2026-10-01T00:00:00.000Z"),
        now,
      })
    ).toBe(true);
  });
});

describe("notification text and badge", () => {
  it("strips tags", () => {
    expect(sanitizeNotificationText("<script>alert(1)</script>Merhaba", 100)).toBe("alert(1)Merhaba");
  });

  it("badge caps at 9+", () => {
    expect(formatUnreadBadge(0)).toBe("");
    expect(formatUnreadBadge(1)).toBe("1");
    expect(formatUnreadBadge(9)).toBe("9");
    expect(formatUnreadBadge(10)).toBe("9+");
  });
});
