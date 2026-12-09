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
