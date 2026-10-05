import { beforeEach, describe, expect, it, vi } from "vitest";

type Msg = {
  id: string;
  authorRole: "USER" | "STAFF";
  body: string;
  createdAt: Date;
  attachments: [];
};

type Ticket = {
  id: string;
  number: number;
  userId: string;
  category: string;
  subject: string;
  status: string;
  awaitingStaff: boolean;
  awaitingUser: boolean;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  messages: Msg[];
};

const { tickets, reset, nextNumber, sendMail, createTransport } = vi.hoisted(() => {
  const tickets: Ticket[] = [];
  const state = { seq: 0 };
  function reset() {
    tickets.length = 0;
    state.seq = 0;
  }
  function nextNumber() {
    state.seq += 1;
    return state.seq;
  }
  const sendMail = vi.fn(async () => ({ messageId: "m" }));
  const createTransport = vi.fn(() => ({ sendMail }));
  return { tickets, reset, nextNumber, sendMail, createTransport };
});

vi.mock("nodemailer", () => ({
  default: { createTransport },
}));

vi.mock("../../prisma/index.js", () => {
  const user = { id: "u1", email: "ada@example.com", name: "Ada" };

  function present(ticket: Ticket) {
    return {
      ...ticket,
      user,
      messages: ticket.messages.map((message) => ({ ...message })),
    };
  }

  return {
    prisma: {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === user.id ? user : null
        ),
      },
      notification: {
        create: vi.fn(async () => ({ id: "n1" })),
      },
      supportTicket: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const seq = nextNumber();
          const now = new Date();
          const message = (data.messages as { create: Record<string, unknown> }).create;
          const ticket: Ticket = {
            id: `t${seq}`,
            number: seq,
            userId: String(data.userId),
            category: String(data.category),
            subject: String(data.subject),
            status: String(data.status),
            awaitingStaff: data.awaitingStaff === true,
            awaitingUser: data.awaitingUser === true,
            createdAt: now,
            updatedAt: now,
            lastActivityAt: now,
            messages: [
              {
                id: `m${seq}`,
                authorRole: message.authorRole as "USER",
                body: String(message.body),
                createdAt: now,
                attachments: [],
              },
            ],
          };
          tickets.push(ticket);
          return { number: ticket.number, category: ticket.category, subject: ticket.subject };
        }),
        findMany: vi.fn(async ({ where }: { where?: { userId?: string } }) => {
          return tickets
            .filter((row) => (where?.userId ? row.userId === where.userId : true))
            .map((row) => ({ ...row }));
        }),
        findFirst: vi.fn(async ({ where }: { where: { number: number; userId?: string } }) => {
          const ticket = tickets.find(
            (row) => row.number === where.number && (where.userId ? row.userId === where.userId : true)
          );
          return ticket ? present(ticket) : null;
        }),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const ticket = tickets.find((row) => row.id === where.id);
          if (!ticket) throw new Error("missing");
          if (typeof data.status === "string") ticket.status = data.status;
          if (typeof data.awaitingStaff === "boolean") ticket.awaitingStaff = data.awaitingStaff;
          if (typeof data.awaitingUser === "boolean") ticket.awaitingUser = data.awaitingUser;
          if (data.lastActivityAt instanceof Date) ticket.lastActivityAt = data.lastActivityAt;
          const created = (data.messages as { create?: Record<string, unknown> } | undefined)?.create;
          if (created) {
            ticket.messages.push({
              id: `m${ticket.messages.length + 1}`,
              authorRole: created.authorRole as "USER" | "STAFF",
              body: String(created.body),
              createdAt: new Date(),
              attachments: [],
            });
          }
          return present(ticket);
        }),
        count: vi.fn(async ({ where }: { where?: { awaitingStaff?: boolean; awaitingUser?: boolean; userId?: string } }) => {
          return tickets.filter((row) => {
            if (where?.awaitingStaff === true && !row.awaitingStaff) return false;
            if (where?.awaitingUser === true && !row.awaitingUser) return false;
            if (where?.userId && row.userId !== where.userId) return false;
            return true;
          }).length;
        }),
      },
    },
  };
});

import { countAdminUnreadTickets, createMyTicket, getAdminTicket, getMyTicket, listMyTickets, replyAdminTicket, replyMyTicket } from "./supportService.js";
import { MAIL_FOOTER } from "./supportDomain.js";
import { SUPPORT_INBOX } from "./supportMail.js";

const userId = "u1";
const FAKE_APP_PASSWORD = "unit-test-app-password";

async function openTicket() {
  return createMyTicket({
    userId,
    category: "OTHER",
    subject: "Konu",
    message: "Mesaj other@evil.com",
  });
}

function sentTos(): string[] {
  return sendMail.mock.calls.map((call) => String(call[0]?.to ?? ""));
}

describe("admin support unread count", () => {
  beforeEach(() => {
    tickets.length = 0;
    reset();
    sendMail.mockClear();
    createTransport.mockClear();
    sendMail.mockResolvedValue({ messageId: "m" });
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
  });

  it("counts a new ticket, clears it when opened, and counts one ticket once", async () => {
    const created = await openTicket();
    expect(await countAdminUnreadTickets()).toBe(1);

    await getAdminTicket(created.publicNumber);
    expect(await countAdminUnreadTickets()).toBe(0);

    await replyMyTicket({ userId, publicNumber: created.publicNumber, message: "Ek not" });
    expect(await countAdminUnreadTickets()).toBe(1);

    await replyMyTicket({ userId, publicNumber: created.publicNumber, message: "İkinci not" });
    expect(await countAdminUnreadTickets()).toBe(1);

    await replyAdminTicket({
      staffUserId: "admin1",
      publicNumber: created.publicNumber,
      message: "Yanıt",
    });
    expect(await countAdminUnreadTickets()).toBe(0);
  });

  it("counts two unread tickets separately and ignores an already seen open ticket", async () => {
    const first = await openTicket();
    await openTicket();
    expect(await countAdminUnreadTickets()).toBe(2);

    await getAdminTicket(first.publicNumber);
    expect(await countAdminUnreadTickets()).toBe(1);
    expect(tickets.find((row) => row.number === 1)?.status).toBe("OPEN");
    expect(tickets.find((row) => row.number === 1)?.awaitingStaff).toBe(false);
  });

  it("mails the ticket owner and the support inbox, not an address from the message", async () => {
    process.env.GMAIL_USER = "sender@example.com";
    process.env.GMAIL_APP_PASSWORD = FAKE_APP_PASSWORD;
    const created = await openTicket();
    await replyMyTicket({
      userId,
      publicNumber: created.publicNumber,
      message: "Ek not other@evil.com",
    });
    await replyAdminTicket({
      staffUserId: "admin1",
      publicNumber: created.publicNumber,
      message: "Yanıt",
    });

    const calls = sendMail.mock.calls.map((call) => call[0] as { to: string; from: string; subject: string; text: string; attachments?: unknown });
    expect(calls.map((mail) => mail.to)).toEqual([
      "ada@example.com",
      SUPPORT_INBOX,
      "ada@example.com",
      SUPPORT_INBOX,
      "ada@example.com",
      SUPPORT_INBOX,
    ]);
    expect(calls.map((mail) => mail.subject)).toEqual([
      "Destek talebinizi aldık — AKT-000001",
      "Yeni destek talebi — AKT-000001",
      "Destek mesajınızı aldık — AKT-000001",
      "Destek talebine yeni cevap — AKT-000001",
      "Destek talebiniz yanıtlandı — AKT-000001",
      "Destek yanıtı kopyası — AKT-000001",
    ]);
    expect(calls.every((mail) => mail.from === "sender@example.com")).toBe(true);
    expect(
      calls.every((mail) => {
        const files = mail.attachments as Array<{ cid?: string; filename?: string }> | undefined;
        return files?.length === 1 && files[0]?.cid === "aktuerya-logo" && files[0]?.filename === "logo-horizontal.png";
      })
    ).toBe(true);
    expect(calls[0]?.text).toContain("Mesaj other@evil.com");
    expect(calls[2]?.text).toContain("Ek not other@evil.com");
    expect(calls[4]?.text).toContain("Yanıt");
    expect(calls.filter((mail) => mail.to === "ada@example.com").every((mail) => mail.text.includes(MAIL_FOOTER))).toBe(true);
    expect(sentTos()).not.toContain("other@evil.com");
    expect(createTransport).toHaveBeenCalledWith({
      service: "gmail",
      auth: { user: "sender@example.com", pass: FAKE_APP_PASSWORD },
    });

    sendMail.mockClear();
    await expect(
      replyMyTicket({ userId: "u2", publicNumber: created.publicNumber, message: "Başkasının talebi" })
    ).rejects.toThrow();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("keeps the ticket when Gmail is not configured or the transport fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const created = await openTicket();
    expect(tickets).toHaveLength(1);
    expect(sendMail).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(" ")).toContain("GMAIL_USER or GMAIL_APP_PASSWORD missing");
    expect(warn.mock.calls.flat().join(" ")).not.toContain(FAKE_APP_PASSWORD);
    warn.mockRestore();

    process.env.GMAIL_USER = "sender@example.com";
    process.env.GMAIL_APP_PASSWORD = FAKE_APP_PASSWORD;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValue(new Error(`smtp down ${FAKE_APP_PASSWORD}`));
    await replyMyTicket({ userId, publicNumber: created.publicNumber, message: "Kayıt kalsın" });
    expect(tickets[0]?.messages.some((message) => message.body === "Kayıt kalsın")).toBe(true);
    expect(await countAdminUnreadTickets()).toBe(1);
    const logged = error.mock.calls.flat().join(" ");
    expect(logged).toContain("[redacted]");
    expect(logged).not.toContain(FAKE_APP_PASSWORD);
    expect(logged).not.toContain("Kayıt kalsın");
    error.mockRestore();
  });

  it("strips spaces from the app password and logs only ticket, role, and result", async () => {
    const spaced = "abcd efgh ijkl mnop";
    process.env.GMAIL_USER = "sender@example.com";
    process.env.GMAIL_APP_PASSWORD = spaced;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await openTicket();
    expect(createTransport).toHaveBeenCalledWith({
      service: "gmail",
      auth: { user: "sender@example.com", pass: "abcdefghijklmnop" },
    });
    const logged = info.mock.calls.flat().join(" ");
    expect(logged).toContain("ticket=AKT-000001");
    expect(logged).toContain("kind=NEW_TICKET");
    expect(logged).toContain("role=USER");
    expect(logged).toContain("role=SUPPORT");
    expect(logged).toContain("attempted=yes");
    expect(logged).toContain("result=ok");
    expect(logged).toContain("messageId=m");
    expect(logged).not.toContain(spaced);
    expect(logged).not.toContain("abcdefghijklmnop");
    expect(logged).not.toContain("Mesaj other@evil.com");
    info.mockRestore();
  });

  it("keeps user and admin unread flags independent across the support flow", async () => {
    const created = await openTicket();
    expect((await listMyTickets(userId)).unreadCount).toBe(0);
    expect(await countAdminUnreadTickets()).toBe(1);

    await replyMyTicket({ userId, publicNumber: created.publicNumber, message: "İkinci mesaj" });
    expect((await listMyTickets(userId)).unreadCount).toBe(0);
    expect(await countAdminUnreadTickets()).toBe(1);

    await getAdminTicket(created.publicNumber);
    expect(await countAdminUnreadTickets()).toBe(0);
    expect((await listMyTickets(userId)).unreadCount).toBe(0);

    await replyAdminTicket({
      staffUserId: "admin1",
      publicNumber: created.publicNumber,
      message: "İlk yanıt",
    });
    expect(await countAdminUnreadTickets()).toBe(0);
    expect((await listMyTickets(userId)).unreadCount).toBe(1);

    expect((await listMyTickets(userId)).unreadCount).toBe(1);

    await getMyTicket(userId, created.publicNumber);
    expect((await listMyTickets(userId)).unreadCount).toBe(0);

    await replyMyTicket({ userId, publicNumber: created.publicNumber, message: "Kullanıcı cevabı" });
    expect((await listMyTickets(userId)).unreadCount).toBe(0);
    expect(await countAdminUnreadTickets()).toBe(1);

    await getAdminTicket(created.publicNumber);
    await replyAdminTicket({
      staffUserId: "admin1",
      publicNumber: created.publicNumber,
      message: "İkinci yanıt",
    });
    expect(await countAdminUnreadTickets()).toBe(0);
    expect((await listMyTickets(userId)).unreadCount).toBe(1);
  });
});
