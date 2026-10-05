import nodemailer from "nodemailer";
import { AktueryaEmailTemplate, aktueryaLogoAttachment } from "../../mail/emailTemplate.js";

const SUBJECT = "Aktüerya Platformu — Şifre Sıfırlama";

function readGmailAuth(): { user: string; pass: string } | null {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (!user || !pass) return null;
  return { user, pass };
}

export function buildPasswordResetMail(to: string, link: string): {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
} {
  const from = process.env.GMAIL_USER?.trim() || "";
  const rendered = AktueryaEmailTemplate({
    title: "Şifrenizi Sıfırlayın",
    intro: ["Aktüerya Platformu hesabınız için bir şifre sıfırlama talebi alındı."],
    action: { label: "Şifremi Sıfırla", href: link },
    notes: [
      "Bu bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir.",
      "Bu talebi siz oluşturmadıysanız bağlantıyı kullanmayın. Şifreniz değişmeden kalır.",
    ],
    textLines: [
      "Merhaba,",
      "",
      "Aktüerya Platformu hesabınız için bir şifre sıfırlama talebi alındı.",
      "Bu bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir.",
      "",
      "Bu talebi siz oluşturmadıysanız bağlantıyı kullanmayın. Şifreniz değişmeden kalır.",
    ],
  });
  return { from, to, subject: SUBJECT, text: rendered.text, html: rendered.html };
}

export async function deliverPasswordResetMail(to: string, link: string): Promise<void> {
  const auth = readGmailAuth();
  if (!auth) {
    console.warn("[auth-mail] kind=password-reset result=skipped");
    return;
  }
  const mail = buildPasswordResetMail(to, link);
  const logo = mail.html.includes("cid:aktuerya-logo") ? aktueryaLogoAttachment() : null;
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user: auth.user, pass: auth.pass },
  });
  const sent = await transport.sendMail({
    from: auth.user,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: logo ? [logo] : undefined,
  });
  const messageId = typeof sent.messageId === "string" ? sent.messageId : "";
  console.info(`[auth-mail] kind=password-reset result=ok${messageId ? ` messageId=${messageId}` : ""}`);
}
