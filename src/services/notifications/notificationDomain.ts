import { PAID_SUBSCRIPTION_PLANS } from "../subscriptionPlans.js";

export const NOTIFICATION_TYPES = ["UPDATE", "ANNOUNCEMENT", "IMPORTANT"] as const;
export const NOTIFICATION_AUDIENCES = ["ALL", "TRIAL", "PAID"] as const;
export const NOTIFICATION_STATUSES = ["DRAFT", "PUBLISHED", "INACTIVE"] as const;

export type NotificationTypeName = (typeof NOTIFICATION_TYPES)[number];
export type NotificationAudienceName = (typeof NOTIFICATION_AUDIENCES)[number];
export type NotificationStatusName = (typeof NOTIFICATION_STATUSES)[number];

export type AudienceProfile = {
  isAdmin: boolean;
  role: string;
  isTrial: boolean;
  plan: string | null;
  subscriptionActive: boolean;
};

export function isNotificationType(v: unknown): v is NotificationTypeName {
  return v === "UPDATE" || v === "ANNOUNCEMENT" || v === "IMPORTANT";
}

export function isNotificationAudience(v: unknown): v is NotificationAudienceName {
  return v === "ALL" || v === "TRIAL" || v === "PAID";
}

/** Admin hesapları kullanıcı hedeflemesine girmez. */
export function audiencesForProfile(profile: AudienceProfile): NotificationAudienceName[] {
  if (profile.isAdmin || profile.role === "ADMIN") return [];
  const out: NotificationAudienceName[] = ["ALL"];
  const trialActive = profile.isTrial === true && profile.subscriptionActive === true;
  if (trialActive) out.push("TRIAL");
  const paid =
    !profile.isTrial &&
    profile.subscriptionActive === true &&
    !!profile.plan &&
    PAID_SUBSCRIPTION_PLANS.has(profile.plan);
  if (paid) out.push("PAID");
  return out;
}

export function matchesNotificationAudience(
  audience: NotificationAudienceName,
  profile: AudienceProfile
): boolean {
  return audiencesForProfile(profile).includes(audience);
}

export function isLivePublished(input: {
  status: string;
  publishedAt: Date | null;
  now: Date;
}): boolean {
  if (input.status !== "PUBLISHED") return false;
  if (!input.publishedAt) return false;
  return input.publishedAt.getTime() <= input.now.getTime();
}

/** Düz metin — HTML/script bırakılmaz */
export function sanitizeNotificationText(raw: unknown, max: number): string {
  const text = typeof raw === "string" ? raw : "";
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
}

export function formatUnreadBadge(count: number): string {
  if (count <= 0) return "";
  if (count > 9) return "9+";
  return String(count);
}
