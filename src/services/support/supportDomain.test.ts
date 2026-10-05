import { describe, expect, it, afterEach } from "vitest";
import {
  CLOSED_TICKET_MESSAGE,
  MAIL_FOOTER,
  canUserReply,
  formatAdminUnreadBadge,
  formatTicketNumber,
  parseAttachment,
  parseTicketNumber,
  sanitizeSupportText,
} from "./supportDomain.js";
import {
  deliverSupportMail,
  resetSupportMailDelivery,
  setSupportMailDelivery,
  supportNewTicketMail,
  userAckMail,
  userReplyNoticeMail,
  type SupportMail,
} from "./supportMail.js";

describe("support tickets", () => {
  afterEach(() => {
    resetSupportMailDelivery();
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
  });

  it("formats the admin unread badge without counting open-but-read tickets", () => {
    expect(formatAdminUnreadBadge(0)).toBe("");
    expect(formatAdminUnreadBadge(1)).toBe("1");
    expect(formatAdminUnreadBadge(2)).toBe("2");
    expect(formatAdminUnreadBadge(99)).toBe("99");
    expect(formatAdminUnreadBadge(100)).toBe("99+");
  });

  it("formats and parses public numbers", () => {
    expect(formatTicketNumber(123)).toBe("AKT-000123");
    expect(parseTicketNumber("AKT-000123")).toBe(123);
    expect(parseTicketNumber("akt-7")).toBe(7);
    expect(parseTicketNumber("clxyz")).toBeNull();
    expect(parseTicketNumber("../1")).toBeNull();
  });

  it("blocks user replies only when closed", () => {
    expect(canUserReply("CLOSED")).toBe(false);
    expect(canUserReply("RESOLVED")).toBe(true);
    expect(CLOSED_TICKET_MESSAGE).toContain("kapatılmıştır");
  });

  it("strips tags from message text", () => {
    expect(sanitizeSupportText("<script>alert(1)</script>Merhaba", 100)).toBe("alert(1)Merhaba");
  });

  it("accepts a real png and rejects a renamed text file", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const parsed = parseAttachment({
      fileName: "../ekran.png",
      mimeType: "image/png",
      dataBase64: png.toString("base64"),
    });
    expect(parsed?.mimeType).toBe("image/png");
    expect(parsed?.fileName.endsWith(".png")).toBe(true);
    expect(parsed?.fileName.includes("..")).toBe(false);
    expect(() =>
      parseAttachment({
        fileName: "not.png",
        mimeType: "image/png",
        dataBase64: Buffer.from("hello").toString("base64"),
      })
    ).toThrow("ATTACHMENT_TYPE");
  });

  it("builds acknowledgement and reply mails without an email reply channel", () => {
    const ack = userAckMail({
      to: "user@example.com",
      publicNumber: "AKT-000123",
      name: "Ada",
      category: "CALCULATION",
      subject: "Dosya farkı",
      message: "dosya-1.pdf sonucu 100",
    });
    expect(ack.subject).toBe("Destek talebinizi aldık — AKT-000123");
    expect(ack.text).toContain("dosya-1.pdf sonucu 100");
    expect(ack.text).toContain(MAIL_FOOTER);
    expect(ack.text.toLowerCase()).not.toContain("reply");

    const answered = userReplyNoticeMail({
      to: "user@example.com",
      publicNumber: "AKT-000123",
      name: null,
      subject: "Dosya farkı",
      reply: "İncelendi",
    });
    expect(answered.subject).toBe("Destek talebiniz yanıtlandı — AKT-000123");
    expect(answered.text).toContain(MAIL_FOOTER);
  });

  it("sends the support copy to the fixed inbox and escapes html", () => {
    const copy = supportNewTicketMail({
      publicNumber: "AKT-000001",
      userName: "Ada",
      userEmail: "user@example.com",
      category: "OTHER",
      subject: "Konu <b>",
      message: `Fiyat < 10 & "net"`,
    });
    expect(copy.to).toBe("info@woontegra.com");
    expect(copy.html).toContain("Fiyat &lt; 10 &amp; &quot;net&quot;");
    expect(copy.html).not.toContain("<script>");
    expect(copy.text).toContain(MAIL_FOOTER);
  });

  it("does not throw when mail delivery fails", async () => {
    setSupportMailDelivery(async () => {
      throw new Error("smtp down");
    });
    const mail: SupportMail = {
      to: "a@b.c",
      subject: "AKT-000001",
      text: "gizli mesaj",
      html: "<p>gizli mesaj</p>",
      meta: { publicNumber: "AKT-000001", kind: "NEW_TICKET", role: "USER" },
    };
    await expect(deliverSupportMail(mail)).resolves.toBeUndefined();
  });
});
