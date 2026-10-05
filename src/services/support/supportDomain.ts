export const SUPPORT_CATEGORIES = ["CALCULATION", "TECHNICAL", "LICENSE", "SUGGESTION", "OTHER"] as const;
export const SUPPORT_STATUSES = [
  "OPEN",
  "IN_REVIEW",
  "WAITING_FOR_USER",
  "ANSWERED",
  "RESOLVED",
  "CLOSED",
] as const;

export type SupportCategoryName = (typeof SUPPORT_CATEGORIES)[number];
export type SupportStatusName = (typeof SUPPORT_STATUSES)[number];

export const CATEGORY_LABEL: Record<SupportCategoryName, string> = {
  CALCULATION: "Hesaplama",
  TECHNICAL: "Teknik Sorun",
  LICENSE: "Lisans-Abonelik",
  SUGGESTION: "Öneri",
  OTHER: "Diğer",
};

export const STATUS_LABEL: Record<SupportStatusName, string> = {
  OPEN: "Açık",
  IN_REVIEW: "İncelemede",
  WAITING_FOR_USER: "Kullanıcı bekleniyor",
  ANSWERED: "Yanıtlandı",
  RESOLVED: "Çözüldü",
  CLOSED: "Kapalı",
};

export const CLOSED_TICKET_MESSAGE =
  "Bu destek talebi kapatılmıştır. Yeni bir konu için yeni destek talebi oluşturabilirsiniz.";

export const MAIL_FOOTER =
  "Talebinizi görüntülemek veya yanıtlamak için Aktüerya Platformu'na giriş yapın.";

/** Kullanıcı badge: açık veya yanıt bekleyen talepler */
export const ACTIVE_TICKET_STATUSES: SupportStatusName[] = [
  "OPEN",
  "IN_REVIEW",
  "WAITING_FOR_USER",
  "ANSWERED",
];

const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp", "application/pdf"] as const;
export type SupportMime = (typeof ALLOWED_MIME)[number];

export const MAX_ATTACHMENT_BYTES = 512 * 1024;
export const MAX_SUBJECT = 160;
export const MAX_MESSAGE = 8000;

export function isSupportCategory(v: unknown): v is SupportCategoryName {
  return typeof v === "string" && (SUPPORT_CATEGORIES as readonly string[]).includes(v);
}

export function isSupportStatus(v: unknown): v is SupportStatusName {
  return typeof v === "string" && (SUPPORT_STATUSES as readonly string[]).includes(v);
}

/** Sidebar rozeti. 0 gizlenir, 100 ve üzeri 99+. */
export function formatAdminUnreadBadge(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  if (count > 99) return "99+";
  return String(Math.floor(count));
}

export function formatTicketNumber(n: number): string {
  return `AKT-${String(n).padStart(6, "0")}`;
}

export function parseTicketNumber(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const match = /^AKT-(\d{1,12})$/i.exec(raw.trim());
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  return n;
}

export function canUserReply(status: SupportStatusName): boolean {
  return status !== "CLOSED";
}

export function sanitizeSupportText(raw: unknown, max: number): string {
  const text = typeof raw === "string" ? raw : "";
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
}

export function sanitizeFileName(raw: unknown): string {
  const text = typeof raw === "string" ? raw : "";
  const base = text.replace(/\\/g, "/").split("/").pop() ?? "";
  const clean = base
    .replace(/[\u0000-\u001F]/g, "")
    .replace(/[^\w.\- ()\u00C0-\u024F]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 80);
  return clean || "ek";
}

function matchesMagic(mime: SupportMime, data: Buffer): boolean {
  if (mime === "image/png") {
    return data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (mime === "image/webp") {
    return data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  }
  return data.length >= 5 && data.toString("ascii", 0, 5) === "%PDF-";
}

export type ParsedAttachment = {
  fileName: string;
  mimeType: SupportMime;
  data: Buffer;
};

export function parseAttachment(
  input: unknown,
  options?: { maxBytes?: number; imagesOnly?: boolean }
): ParsedAttachment | null {
  if (input == null || input === "") return null;
  if (typeof input !== "object") {
    throw new Error("ATTACHMENT_INVALID");
  }
  const maxBytes = options?.maxBytes ?? MAX_ATTACHMENT_BYTES;
  const raw = input as { fileName?: unknown; mimeType?: unknown; dataBase64?: unknown };
  if (typeof raw.dataBase64 !== "string" || raw.dataBase64.trim() === "") return null;
  if (!(ALLOWED_MIME as readonly string[]).includes(String(raw.mimeType))) {
    throw new Error("ATTACHMENT_TYPE");
  }
  const mime = raw.mimeType as SupportMime;
  if (options?.imagesOnly && mime === "application/pdf") {
    throw new Error("ATTACHMENT_TYPE");
  }
  const b64 = raw.dataBase64.replace(/\s/g, "");
  if (b64.length > Math.ceil((maxBytes * 4) / 3) + 8) {
    throw new Error("ATTACHMENT_SIZE");
  }
  const data = Buffer.from(b64, "base64");
  if (data.length === 0 || data.length > maxBytes) {
    throw new Error("ATTACHMENT_SIZE");
  }
  if (!matchesMagic(mime, data)) {
    throw new Error("ATTACHMENT_TYPE");
  }
  return { fileName: sanitizeFileName(raw.fileName), mimeType: mime, data };
}
