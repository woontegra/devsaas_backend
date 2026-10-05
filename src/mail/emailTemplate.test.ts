import { describe, expect, it } from "vitest";
import { AktueryaEmailTemplate, AKTUERYA_LOGO_CID, escapeHtml } from "./emailTemplate.js";
import { buildPasswordResetMail } from "../services/auth/passwordResetMail.js";
import {
  supportNewTicketMail,
  supportUserFollowUpMail,
  userAckMail,
  userFollowUpAckMail,
  userReplyNoticeMail,
} from "../services/support/supportMail.js";

describe("AktueryaEmailTemplate", () => {
  it("renders a compact light card with the corporate footer", () => {
    const mail = AktueryaEmailTemplate({
      title: "Örnek Başlık",
      intro: ["Kısa açıklama"],
      action: { label: "Devam", href: "https://app.example.com/go" },
      textLines: ["Kısa açıklama"],
      logoSrc: `cid:${AKTUERYA_LOGO_CID}`,
    });
    expect(mail.html).toContain("background:#f3f5f8");
    expect(mail.html).toContain("max-width:600px");
    expect(mail.html).toContain("background:#ffffff");
    expect(mail.html).toContain("Örnek Başlık");
    expect(mail.html).toContain(`cid:${AKTUERYA_LOGO_CID}`);
    expect(mail.html).toContain("bgcolor=\"#123b63\"");
    expect(mail.html).toContain("Aktüerya Platformu");
    expect(mail.html).toContain("Woontegra Teknoloji Yazılım ve Dijital Hizmetler");
    expect(mail.html).toContain("otomatik olarak gönderilmiştir");
    expect(mail.text).toContain("Kısa açıklama");
    expect(mail.text).toContain("https://app.example.com/go");
    expect(mail.text).toContain("Woontegra Teknoloji Yazılım ve Dijital Hizmetler");
  });

  it("escapes user content and stays readable without a logo", () => {
    const hostile = `<script>alert("x")</script>`;
    const mail = AktueryaEmailTemplate({
      title: "Başlık",
      facts: [{ label: "Konu", value: hostile }],
      textLines: [hostile],
      logoSrc: null,
    });
    expect(escapeHtml(hostile)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(mail.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain(`cid:${AKTUERYA_LOGO_CID}`);
    expect(mail.html).toContain(">Aktüerya<");
    expect(mail.text).toContain(hostile);
  });
});

describe("system mail templates", () => {
  it("builds the password reset mail from the shared template", () => {
    const link = "https://app.example.com/sifre-sifirla?token=raw-token-value";
    const mail = buildPasswordResetMail("user@example.com", link);
    expect(mail.subject).toBe("Aktüerya Platformu — Şifre Sıfırlama");
    expect(mail.html).toContain("Şifrenizi Sıfırlayın");
    expect(mail.html).toContain("Şifremi Sıfırla");
    expect(mail.html).toContain("Bu bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir.");
    expect(mail.html).toContain("Bu talebi siz oluşturmadıysanız bağlantıyı kullanmayın.");
    expect(mail.html).toContain(`href="${link}"`);
    expect(mail.html.split(link).join("")).not.toContain("raw-token-value");
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`cid:${AKTUERYA_LOGO_CID}`);
  });

  it("builds support mails with escaped fields and the right call to action", () => {
    const previousFrontend = process.env.FRONTEND_URL;
    const previousPublic = process.env.PUBLIC_APP_URL;
    process.env.FRONTEND_URL = "https://app.example.com";
    delete process.env.PUBLIC_APP_URL;
    try {
    const hostile = `Fiyat < 10 & "net"`;

    const created = userAckMail({
      to: "ada@example.com",
      publicNumber: "AKT-000123",
      name: "Ada <admin>",
      category: "CALCULATION",
      subject: "Dosya <b>",
      message: hostile,
    });
    expect(created.subject).toBe("Destek talebinizi aldık — AKT-000123");
    expect(created.to).toBe("ada@example.com");
    expect(created.html).toContain("Destek Talebinizi Aldık");
    expect(created.html).toContain("AKT-000123");
    expect(created.html).toContain("Hesaplama");
    expect(created.html).toContain("Talebi Görüntüle");
    expect(created.html).toContain("https://app.example.com/support/AKT-000123");
    expect(created.html).toContain("Ada &lt;admin&gt;");
    expect(created.html).toContain("Dosya &lt;b&gt;");
    expect(created.html).toContain("Fiyat &lt; 10 &amp; &quot;net&quot;");
    expect(created.html).not.toContain("<script>");
    expect(created.text).toContain(hostile);

    const copy = supportNewTicketMail({
      publicNumber: "AKT-000123",
      userName: "Ada <admin>",
      userEmail: "ada@example.com",
      category: "OTHER",
      subject: "Konu <b>",
      message: hostile,
    });
    expect(copy.to).toBe("info@woontegra.com");
    expect(copy.html).toContain("Yeni Destek Talebi");
    expect(copy.html).toContain("ada@example.com");
    expect(copy.html).toContain("https://app.example.com/admin/support/AKT-000123");
    expect(copy.html).toContain("Fiyat &lt; 10 &amp; &quot;net&quot;");

    const follow = userFollowUpAckMail({
      to: "ada@example.com",
      publicNumber: "AKT-000123",
      name: "Ada",
      subject: "Dosya",
      message: "Ek not",
    });
    expect(follow.html).toContain("Mesajınızı Aldık");
    expect(follow.html).toContain("Talebi Görüntüle");
    expect(follow.text).toContain("Ek not");

    const reply = userReplyNoticeMail({
      to: "ada@example.com",
      publicNumber: "AKT-000123",
      name: "Ada",
      subject: "Dosya",
      reply: "İncelendi <ok>",
    });
    expect(reply.html).toContain("Destek Talebiniz Yanıtlandı");
    expect(reply.html).toContain("Yanıtı Görüntüle");
    expect(reply.html).toContain("İncelendi &lt;ok&gt;");
    expect(reply.html).toContain("https://app.example.com/support/AKT-000123");

    const staff = supportUserFollowUpMail({
      publicNumber: "AKT-000123",
      userName: "Ada",
      userEmail: "ada@example.com",
      subject: "Dosya",
      message: "Ek not",
    });
    expect(staff.to).toBe("info@woontegra.com");
    expect(staff.html).toContain("Kullanıcıdan Yeni Mesaj");
    expect(staff.html).toContain("https://app.example.com/admin/support/AKT-000123");
    expect(staff.text).toContain("Ek not");
    } finally {
      if (previousFrontend === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previousFrontend;
      if (previousPublic === undefined) delete process.env.PUBLIC_APP_URL;
      else process.env.PUBLIC_APP_URL = previousPublic;
    }
  });
});
