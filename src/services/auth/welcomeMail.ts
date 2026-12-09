import nodemailer from "nodemailer";
import { AktueryaEmailTemplate, aktueryaLogoAttachment } from "../../mail/emailTemplate.js";

const SUBJECT = "Aktüerya Platformu — Hesabınız Oluşturuldu";

export type WelcomeMailInput = {
  to: string;
  name: string | null;
  isTrial: boolean;
  expiresAt: Date;
  setupLink: string;
  loginUrl: string;
  linkValidDays: number;
};

function formatTrDate(d: Date): string {
  return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });
}

export function buildWelcomeMail(input: WelcomeMailInput) {
  const greeting = input.name?.trim() ? `Sayın ${input.name.trim()},` : "Merhaba,";
  const until = formatTrDate(input.expiresAt);
  const period = input.isTrial
    ? `Deneme süreniz ${until} tarihine kadar geçerlidir. Bu süre içinde sınırsız hesap yapabilirsiniz.`
    : `Aboneliğiniz ${until} tarihine kadar geçerlidir.`;
  const linkNote = `Şifre belirleme bağlantısı ${input.linkValidDays} gün geçerlidir ve bir kez kullanılabilir. Süresi dolarsa giriş ekranındaki "Şifremi unuttum?" ile yeni bağlantı isteyebilirsiniz.`;
  const rendered = AktueryaEmailTemplate({
    title: "Aktüerya Platformu'na Hoş Geldiniz",
    intro: [greeting, "Sizin için bir Aktüerya Hesaplama Platformu hesabı oluşturuldu. Giriş yapmadan önce aşağıdaki düğmeyle şifrenizi belirleyin."],
    facts: [
      { label: "Giriş e-postası", value: input.to },
      { label: "Giriş adresi", value: input.loginUrl },
      { label: input.isTrial ? "Deneme bitişi" : "Abonelik bitişi", value: until },
    ],
    action: { label: "Şifremi Belirle", href: input.setupLink },
    notes: [period, linkNote],
    textLines: [
      greeting,
      "",
      "Sizin için bir Aktüerya Hesaplama Platformu hesabı oluşturuldu.",
      `Giriş e-postası: ${input.to}`,
      `Giriş adresi: ${input.loginUrl}`,
      "",
      `Şifrenizi belirlemek için: ${input.setupLink}`,
      "",
      period,
      linkNote,
    ],
  });
  return { to: input.to, subject: SUBJECT, text: rendered.text, html: rendered.html };
}

/** Gönderildiyse true; e-posta ayarı yoksa ya da hata olursa false (hesap açma işlemini bozmaz). */
export async function deliverWelcomeMail(input: WelcomeMailInput): Promise<boolean> {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (!user || !pass) {
    console.warn("[auth-mail] kind=welcome result=skipped");
    return false;
  }
  try {
    const mail = buildWelcomeMail(input);
    const logo = mail.html.includes("cid:aktuerya-logo") ? aktueryaLogoAttachment() : null;
    const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
    await transport.sendMail({
      from: user,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      attachments: logo ? [logo] : undefined,
    });
    console.info("[auth-mail] kind=welcome result=ok");
    return true;
  } catch {
    console.error("[auth-mail] kind=welcome result=failed");
    return false;
  }
}

/** Yeni kullanıcı açıldığında yöneticiye (destek kutusu) bilgi e-postası. */
export const NEW_USER_NOTICE_INBOX = "info@woontegra.com";

export type NewUserNoticeInput = {
  source: "admin" | "demo";
  name: string | null;
  email: string;
  phone?: string | null;
  isTrial: boolean;
  expiresAt: Date;
  welcomeMailSent?: boolean;
};

export function buildNewUserNotice(input: NewUserNoticeInput) {
  const sourceLabel = input.source === "demo" ? "Websitesinden demo talebi" : "Yönetim panelinden oluşturuldu";
  const facts = [
    { label: "Ad Soyad", value: input.name?.trim() || "—" },
    { label: "E-posta", value: input.email },
    ...(input.phone ? [{ label: "Telefon", value: input.phone }] : []),
    { label: "Nereden", value: sourceLabel },
    { label: input.isTrial ? "Deneme bitişi" : "Abonelik bitişi", value: formatTrDate(input.expiresAt) },
    ...(input.source === "admin"
      ? [{ label: "Hoş geldin e-postası", value: input.welcomeMailSent ? "Gönderildi" : "Gönderilemedi" }]
      : []),
  ];
  const rendered = AktueryaEmailTemplate({
    title: "Yeni kullanıcı oluşturuldu",
    intro: ["Aktüerya Platformu'nda yeni bir kullanıcı hesabı açıldı."],
    facts,
    textLines: ["Aktüerya Platformu'nda yeni bir kullanıcı hesabı açıldı.", "", ...facts.map((f) => `${f.label}: ${f.value}`)],
  });
  const who = input.name?.trim() || input.email;
  return {
    to: NEW_USER_NOTICE_INBOX,
    subject: `Aktüerya — Yeni kullanıcı: ${who}${input.isTrial ? " (Deneme)" : ""}`,
    text: rendered.text,
    html: rendered.html,
  };
}

/** Hata olursa sessizce false döner; hesap açma işlemini bozmaz. */
export async function deliverNewUserNotice(input: NewUserNoticeInput): Promise<boolean> {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (!user || !pass) return false;
  try {
    const mail = buildNewUserNotice(input);
    const logo = mail.html.includes("cid:aktuerya-logo") ? aktueryaLogoAttachment() : null;
    const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
    await transport.sendMail({
      from: user,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      attachments: logo ? [logo] : undefined,
    });
    console.info("[auth-mail] kind=new-user-notice result=ok");
    return true;
  } catch {
    console.error("[auth-mail] kind=new-user-notice result=failed");
    return false;
  }
}
