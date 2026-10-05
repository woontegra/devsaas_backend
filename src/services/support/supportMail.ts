import nodemailer from "nodemailer";
import { AktueryaEmailTemplate, aktueryaLogoAttachment } from "../../mail/emailTemplate.js";
import {
  CATEGORY_LABEL,
  MAIL_FOOTER,
  type SupportCategoryName,
} from "./supportDomain.js";

/** Destek kopyalarının gideceği sabit adres. */
export const SUPPORT_INBOX = "info@woontegra.com";

export type SupportMailRole = "USER" | "SUPPORT";

export type SupportMail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  meta: {
    publicNumber: string;
    kind: string;
    role: SupportMailRole;
  };
};

type MailDelivery = (mail: SupportMail) => Promise<void>;

function readGmailAuth(): { user: string; pass: string } | null {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  // Google uygulama şifresi 16 karakterdir; .env'e boşluklu yapıştırılırsa SMTP reddeder.
  const pass = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (!user || !pass) return null;
  return { user, pass };
}

function redactSecrets(message: string): string {
  const raw = process.env.GMAIL_APP_PASSWORD ?? "";
  const compact = raw.replace(/\s/g, "");
  let out = message;
  if (raw) out = out.split(raw).join("[redacted]");
  if (compact) out = out.split(compact).join("[redacted]");
  return out;
}

function logMail(
  mail: SupportMail,
  result: "ok" | "failed" | "skipped",
  extra?: { messageId?: string; error?: string }
): void {
  const parts = [
    "[support-mail]",
    `ticket=${mail.meta.publicNumber}`,
    `kind=${mail.meta.kind}`,
    `role=${mail.meta.role}`,
    `attempted=${result === "skipped" ? "no" : "yes"}`,
    `result=${result}`,
  ];
  if (extra?.messageId) parts.push(`messageId=${extra.messageId}`);
  if (extra?.error) parts.push(`error=${redactSecrets(extra.error)}`);
  const line = parts.join(" ");
  if (result === "failed") console.error(line);
  else if (result === "skipped") console.warn(line);
  else console.info(line);
}

async function gmailDeliver(mail: SupportMail): Promise<void> {
  const auth = readGmailAuth();
  if (!auth) {
    logMail(mail, "skipped", { error: "GMAIL_USER or GMAIL_APP_PASSWORD missing" });
    return;
  }
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user: auth.user, pass: auth.pass },
  });
  const logo = mail.html.includes("cid:aktuerya-logo") ? aktueryaLogoAttachment() : null;
  const sent = await transport.sendMail({
    from: auth.user,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: logo ? [logo] : undefined,
  });
  logMail(mail, "ok", { messageId: typeof sent.messageId === "string" ? sent.messageId : undefined });
}

let deliver: MailDelivery = gmailDeliver;

export function setSupportMailDelivery(next: MailDelivery): void {
  deliver = next;
}

export function resetSupportMailDelivery(): void {
  deliver = gmailDeliver;
}

export async function deliverSupportMail(mail: SupportMail): Promise<void> {
  try {
    await deliver(mail);
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    const message = err instanceof Error ? err.message : "error";
    logMail(mail, "failed", { error: `${name}: ${message}` });
  }
}

function appBase(): string {
  const raw = process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || "";
  return raw.replace(/\/$/, "");
}

function ticketHref(publicNumber: string, audience: "user" | "support"): string | null {
  const base = appBase();
  if (!base) return null;
  const path = audience === "support" ? `/admin/support/${encodeURIComponent(publicNumber)}` : `/support/${encodeURIComponent(publicNumber)}`;
  return `${base}${path}`;
}

function greeting(name: string | null): string {
  return `Merhaba${name ? ` ${name}` : ""},`;
}

function compose(input: {
  to: string;
  subject: string;
  title: string;
  intro: string[];
  badge?: string;
  facts?: Array<{ label: string; value: string }>;
  callout?: { label: string; text: string };
  actionLabel?: string;
  href?: string | null;
  textLines: string[];
  meta: SupportMail["meta"];
}): SupportMail {
  const action = input.href && input.actionLabel ? { label: input.actionLabel, href: input.href } : undefined;
  const rendered = AktueryaEmailTemplate({
    title: input.title,
    intro: input.intro,
    badge: input.badge,
    facts: input.facts,
    callout: input.callout,
    action,
    textLines: [...input.textLines, "", appBase() ? `Platform: ${appBase()}` : "", MAIL_FOOTER],
  });
  return { to: input.to, subject: input.subject, text: rendered.text, html: rendered.html, meta: input.meta };
}

export function userAckMail(input: {
  to: string;
  publicNumber: string;
  name: string | null;
  category: SupportCategoryName;
  subject: string;
  message: string;
}): SupportMail {
  return compose({
    to: input.to,
    subject: `Destek talebinizi aldık — ${input.publicNumber}`,
    title: "Destek Talebinizi Aldık",
    intro: [greeting(input.name), "Destek talebiniz alındı."],
    badge: input.publicNumber,
    facts: [
      { label: "Konu", value: input.subject },
      { label: "Kategori", value: CATEGORY_LABEL[input.category] },
    ],
    callout: { label: "Mesajınız", text: input.message },
    actionLabel: "Talebi Görüntüle",
    href: ticketHref(input.publicNumber, "user"),
    meta: { publicNumber: input.publicNumber, kind: "NEW_TICKET", role: "USER" },
    textLines: [
      greeting(input.name),
      `Destek talebiniz alındı. Talep no: ${input.publicNumber}`,
      `Kategori: ${CATEGORY_LABEL[input.category]}`,
      `Konu: ${input.subject}`,
      "Mesajınız:",
      input.message,
    ],
  });
}

export function supportNewTicketMail(input: {
  publicNumber: string;
  userName: string | null;
  userEmail: string;
  category: SupportCategoryName;
  subject: string;
  message: string;
}): SupportMail {
  return compose({
    to: SUPPORT_INBOX,
    subject: `Yeni destek talebi — ${input.publicNumber}`,
    title: "Yeni Destek Talebi",
    intro: ["Yeni bir destek talebi oluşturuldu."],
    badge: input.publicNumber,
    facts: [
      { label: "Ad", value: input.userName ?? "—" },
      { label: "E-posta", value: input.userEmail },
      { label: "Kategori", value: CATEGORY_LABEL[input.category] },
      { label: "Konu", value: input.subject },
    ],
    callout: { label: "Mesaj", text: input.message },
    actionLabel: "Talebi Görüntüle",
    href: ticketHref(input.publicNumber, "support"),
    meta: { publicNumber: input.publicNumber, kind: "NEW_TICKET", role: "SUPPORT" },
    textLines: [
      `Talep no: ${input.publicNumber}`,
      `Kullanıcı: ${input.userName ?? "—"}`,
      `E-posta: ${input.userEmail}`,
      `Kategori: ${CATEGORY_LABEL[input.category]}`,
      `Konu: ${input.subject}`,
      "Mesaj:",
      input.message,
    ],
  });
}

export function userFollowUpAckMail(input: {
  to: string;
  publicNumber: string;
  name: string | null;
  subject: string;
  message: string;
}): SupportMail {
  return compose({
    to: input.to,
    subject: `Destek mesajınızı aldık — ${input.publicNumber}`,
    title: "Mesajınızı Aldık",
    intro: [greeting(input.name), "Mesajınız destek talebine eklendi."],
    badge: input.publicNumber,
    facts: [{ label: "Konu", value: input.subject }],
    callout: { label: "Mesajınız", text: input.message },
    actionLabel: "Talebi Görüntüle",
    href: ticketHref(input.publicNumber, "user"),
    meta: { publicNumber: input.publicNumber, kind: "USER_MESSAGE", role: "USER" },
    textLines: [
      greeting(input.name),
      `${input.publicNumber} numaralı destek talebinize yazdığınız mesaj alındı.`,
      `Konu: ${input.subject}`,
      "Mesajınız:",
      input.message,
    ],
  });
}

export function userReplyNoticeMail(input: {
  to: string;
  publicNumber: string;
  name: string | null;
  subject: string;
  reply: string;
}): SupportMail {
  return compose({
    to: input.to,
    subject: `Destek talebiniz yanıtlandı — ${input.publicNumber}`,
    title: "Destek Talebiniz Yanıtlandı",
    intro: [greeting(input.name), `${input.publicNumber} numaralı destek talebiniz yanıtlandı.`],
    badge: input.publicNumber,
    facts: [{ label: "Konu", value: input.subject }],
    callout: { label: "Destek yanıtı", text: input.reply },
    actionLabel: "Yanıtı Görüntüle",
    href: ticketHref(input.publicNumber, "user"),
    meta: { publicNumber: input.publicNumber, kind: "ADMIN_REPLY", role: "USER" },
    textLines: [
      greeting(input.name),
      `${input.publicNumber} numaralı destek talebiniz yanıtlandı.`,
      `Konu: ${input.subject}`,
      "Yanıt:",
      input.reply,
    ],
  });
}

export function supportReplyCopyMail(input: {
  publicNumber: string;
  userName: string | null;
  userEmail: string;
  subject: string;
  reply: string;
}): SupportMail {
  return compose({
    to: SUPPORT_INBOX,
    subject: `Destek yanıtı kopyası — ${input.publicNumber}`,
    title: "Destek Yanıtı Kopyası",
    intro: ["Kullanıcıya gönderilen destek yanıtının kopyası."],
    badge: input.publicNumber,
    facts: [
      { label: "Ad", value: input.userName ?? "—" },
      { label: "E-posta", value: input.userEmail },
      { label: "Konu", value: input.subject },
    ],
    callout: { label: "Gönderilen yanıt", text: input.reply },
    actionLabel: "Talebi Görüntüle",
    href: ticketHref(input.publicNumber, "support"),
    meta: { publicNumber: input.publicNumber, kind: "ADMIN_REPLY", role: "SUPPORT" },
    textLines: [
      `Talep no: ${input.publicNumber}`,
      `Kullanıcı: ${input.userName ?? "—"} <${input.userEmail}>`,
      `Konu: ${input.subject}`,
      "Gönderilen yanıt:",
      input.reply,
    ],
  });
}

export function supportUserFollowUpMail(input: {
  publicNumber: string;
  userName: string | null;
  userEmail: string;
  subject: string;
  message: string;
}): SupportMail {
  return compose({
    to: SUPPORT_INBOX,
    subject: `Destek talebine yeni cevap — ${input.publicNumber}`,
    title: "Kullanıcıdan Yeni Mesaj",
    intro: ["Destek talebine kullanıcıdan yeni bir mesaj eklendi."],
    badge: input.publicNumber,
    facts: [
      { label: "Ad", value: input.userName ?? "—" },
      { label: "E-posta", value: input.userEmail },
      { label: "Konu", value: input.subject },
    ],
    callout: { label: "Yeni mesaj", text: input.message },
    actionLabel: "Talebi Görüntüle",
    href: ticketHref(input.publicNumber, "support"),
    meta: { publicNumber: input.publicNumber, kind: "USER_MESSAGE", role: "SUPPORT" },
    textLines: [
      `Talep no: ${input.publicNumber}`,
      `Kullanıcı: ${input.userName ?? "—"}`,
      `E-posta: ${input.userEmail}`,
      `Konu: ${input.subject}`,
      "Yeni mesaj:",
      input.message,
    ],
  });
}
