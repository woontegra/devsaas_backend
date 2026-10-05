import { vi, describe, expect, it, beforeEach } from "vitest";

const { sendMail, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn(async () => ({ messageId: "<m1@test>" }));
  const createTransport = vi.fn(() => ({ sendMail }));
  return { sendMail, createTransport };
});

vi.mock("nodemailer", () => ({
  default: { createTransport },
}));

describe("password reset mail", () => {
  beforeEach(() => {
    sendMail.mockClear();
    createTransport.mockClear();
    process.env.GMAIL_USER = "info@woontegra.com";
    process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
  });

  it("sends a plain and html message through the Gmail transport without logging the link", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { deliverPasswordResetMail } = await import("./passwordResetMail.js");
    const link = "https://app.example.com/sifre-sifirla?token=raw-token-value";
    await deliverPasswordResetMail("user@example.com", link);

    expect(createTransport).toHaveBeenCalledWith({
      service: "gmail",
      auth: { user: "info@woontegra.com", pass: "abcdefghijklmnop" },
    });
    const sent = sendMail.mock.calls[0]?.[0] as {
      from: string;
      to: string;
      subject: string;
      text: string;
      html: string;
      attachments?: Array<{ cid?: string; filename?: string }>;
    };
    expect(sent.from).toBe("info@woontegra.com");
    expect(sent.to).toBe("user@example.com");
    expect(sent.subject).toBe("Aktüerya Platformu — Şifre Sıfırlama");
    expect(sent.text).toContain(link);
    expect(sent.text).toContain("Bu talebi siz oluşturmadıysanız bağlantıyı kullanmayın.");
    expect(sent.html).toContain("Şifremi Sıfırla");
    expect(sent.html).toContain("cid:aktuerya-logo");
    expect(sent.html.split(link).join("")).not.toContain("raw-token-value");
    expect(sent.attachments?.[0]?.cid).toBe("aktuerya-logo");
    expect(sent.attachments?.[0]?.filename).toBe("logo-horizontal.png");
    expect(info.mock.calls.flat().join(" ")).not.toContain("raw-token-value");
    info.mockRestore();
  });

  it("does not throw or call Gmail when credentials are missing", async () => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { deliverPasswordResetMail } = await import("./passwordResetMail.js");
    await expect(deliverPasswordResetMail("user@example.com", "https://app.example.com/sifre-sifirla?token=x")).resolves.toBeUndefined();
    expect(sendMail).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
