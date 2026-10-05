import type { SupportAuthorRole, SupportCategory, SupportTicketStatus } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { getUserAccessProfile } from "../subscriptionAccessService.js";
import {
  CATEGORY_LABEL,
  CLOSED_TICKET_MESSAGE,
  canUserReply,
  formatTicketNumber,
  isSupportCategory,
  isSupportStatus,
  parseAttachment,
  parseTicketNumber,
  sanitizeSupportText,
  MAX_MESSAGE,
  MAX_SUBJECT,
  type SupportCategoryName,
  type SupportStatusName,
} from "./supportDomain.js";
import {
  deliverSupportMail,
  supportNewTicketMail,
  supportReplyCopyMail,
  supportUserFollowUpMail,
  userAckMail,
  userFollowUpAckMail,
  userReplyNoticeMail,
} from "./supportMail.js";

export class SupportServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type AttachmentInput = { fileName: string; mimeType: string; data: Buffer };

function readAttachment(raw: unknown): AttachmentInput | null {
  try {
    return parseAttachment(raw);
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code === "ATTACHMENT_SIZE") {
      throw new SupportServiceError("Dosya 512 KB sınırını aşıyor.", 400, "ATTACHMENT_SIZE");
    }
    if (code === "ATTACHMENT_TYPE") {
      throw new SupportServiceError("Yalnızca PNG, JPEG, WEBP veya PDF yüklenebilir.", 400, "ATTACHMENT_TYPE");
    }
    throw new SupportServiceError("Dosya geçersiz.", 400, "ATTACHMENT_INVALID");
  }
}

const messageSelect = {
  id: true,
  authorRole: true,
  body: true,
  createdAt: true,
  attachments: {
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
  },
} as const;

async function loadOwned(userId: string, publicNumber: string) {
  const number = parseTicketNumber(publicNumber);
  if (!number) return null;
  return prisma.supportTicket.findFirst({
    where: { number, userId },
  });
}

export async function listMyTickets(userId: string, pageSize = 20) {
  const take = Math.min(50, Math.max(1, pageSize));
  const [rows, unreadCount] = await Promise.all([
    prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { lastActivityAt: "desc" },
      take,
      select: {
        number: true,
        category: true,
        subject: true,
        status: true,
        awaitingUser: true,
        createdAt: true,
        lastActivityAt: true,
      },
    }),
    prisma.supportTicket.count({
      where: { userId, awaitingUser: true },
    }),
  ]);
  return {
    unreadCount,
    items: rows.map((row) => ({
      publicNumber: formatTicketNumber(row.number),
      category: row.category,
      categoryLabel: CATEGORY_LABEL[row.category],
      subject: row.subject,
      status: row.status,
      awaitingUser: row.awaitingUser,
      createdAt: row.createdAt.toISOString(),
      lastActivityAt: row.lastActivityAt.toISOString(),
    })),
  };
}

export async function getMyTicket(userId: string, publicNumber: string) {
  const number = parseTicketNumber(publicNumber);
  if (!number) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  const row = await prisma.supportTicket.findFirst({
    where: { number, userId },
    include: {
      messages: { orderBy: { createdAt: "asc" }, select: messageSelect },
    },
  });
  if (!row) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  if (row.awaitingUser) {
    await prisma.supportTicket.update({
      where: { id: row.id },
      data: { awaitingUser: false },
    });
  }
  return {
    publicNumber: formatTicketNumber(row.number),
    category: row.category,
    categoryLabel: CATEGORY_LABEL[row.category],
    subject: row.subject,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
    closed: row.status === "CLOSED",
    closedMessage: row.status === "CLOSED" ? CLOSED_TICKET_MESSAGE : null,
    messages: row.messages.map((message) => ({
      id: message.id,
      authorRole: message.authorRole,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
      attachments: message.attachments,
    })),
  };
}

async function createPersonalNotice(input: {
  userId: string;
  publicNumber: string;
  staffUserId: string;
}) {
  const title = `Destek talebiniz yanıtlandı — ${input.publicNumber}`;
  await prisma.notification.create({
    data: {
      title,
      summary: title,
      content: `${input.publicNumber} numaralı destek talebine yanıt verildi. Talebi görüntülemek için bildirime tıklayın.`,
      type: "ANNOUNCEMENT",
      audience: "ALL",
      status: "PUBLISHED",
      publishedAt: new Date(),
      isCritical: false,
      recipientUserId: input.userId,
      linkPath: `/support/${input.publicNumber}`,
      createdById: input.staffUserId,
    },
  });
}

export async function createMyTicket(input: {
  userId: string;
  category: unknown;
  subject: unknown;
  message: unknown;
  attachment?: unknown;
}) {
  if (!isSupportCategory(input.category)) {
    throw new SupportServiceError("Kategori geçersiz.", 400, "CATEGORY_INVALID");
  }
  const subject = sanitizeSupportText(input.subject, MAX_SUBJECT);
  const message = sanitizeSupportText(input.message, MAX_MESSAGE);
  if (!subject || !message) {
    throw new SupportServiceError("Konu ve mesaj zorunludur.", 400, "FIELDS_REQUIRED");
  }
  const attachment = readAttachment(input.attachment);
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, email: true, name: true },
  });
  if (!user) throw new SupportServiceError("Kullanıcı bulunamadı.", 401, "UNAUTHORIZED");

  const created = await prisma.supportTicket.create({
    data: {
      userId: user.id,
      category: input.category as SupportCategory,
      subject,
      status: "OPEN",
      awaitingStaff: true,
      awaitingUser: false,
      messages: {
        create: {
          authorId: user.id,
          authorRole: "USER",
          body: message,
          attachments: attachment
            ? {
                create: {
                  fileName: attachment.fileName,
                  mimeType: attachment.mimeType,
                  sizeBytes: attachment.data.length,
                  data: attachment.data,
                },
              }
            : undefined,
        },
      },
    },
    select: { number: true, category: true, subject: true },
  });

  const publicNumber = formatTicketNumber(created.number);
  const category = created.category as SupportCategoryName;
  await deliverSupportMail(
    userAckMail({
      to: user.email,
      publicNumber,
      name: user.name,
      category,
      subject: created.subject,
      message,
    })
  );
  const supportCopy = supportNewTicketMail({
    publicNumber,
    userName: user.name,
    userEmail: user.email,
    category,
    subject: created.subject,
    message,
  });
  if (supportCopy) await deliverSupportMail(supportCopy);

  return getMyTicket(user.id, publicNumber);
}

export async function replyMyTicket(input: {
  userId: string;
  publicNumber: string;
  message: unknown;
  attachment?: unknown;
}) {
  const ticket = await loadOwned(input.userId, input.publicNumber);
  if (!ticket) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  if (!canUserReply(ticket.status)) {
    throw new SupportServiceError(CLOSED_TICKET_MESSAGE, 409, "TICKET_CLOSED");
  }
  const message = sanitizeSupportText(input.message, MAX_MESSAGE);
  if (!message) throw new SupportServiceError("Mesaj zorunludur.", 400, "FIELDS_REQUIRED");
  const attachment = readAttachment(input.attachment);
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { email: true, name: true },
  });
  if (!user) throw new SupportServiceError("Kullanıcı bulunamadı.", 401, "UNAUTHORIZED");

  await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: {
      status: "OPEN",
      awaitingStaff: true,
      awaitingUser: false,
      lastActivityAt: new Date(),
      messages: {
        create: {
          authorId: input.userId,
          authorRole: "USER" satisfies SupportAuthorRole,
          body: message,
          attachments: attachment
            ? {
                create: {
                  fileName: attachment.fileName,
                  mimeType: attachment.mimeType,
                  sizeBytes: attachment.data.length,
                  data: attachment.data,
                },
              }
            : undefined,
        },
      },
    },
  });

  const publicNumber = formatTicketNumber(ticket.number);
  await deliverSupportMail(
    userFollowUpAckMail({
      to: user.email,
      publicNumber,
      name: user.name,
      subject: ticket.subject,
      message,
    })
  );
  await deliverSupportMail(
    supportUserFollowUpMail({
      publicNumber,
      userName: user.name,
      userEmail: user.email,
      subject: ticket.subject,
      message,
    })
  );
  return getMyTicket(input.userId, publicNumber);
}

/** Liste satırındaki “Yeni cevap” ile aynı alan: awaitingStaff */
export async function countAdminUnreadTickets(): Promise<number> {
  return prisma.supportTicket.count({ where: { awaitingStaff: true } });
}

export async function listAdminTickets(params: {
  q?: string;
  status?: string;
  category?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const where: {
    status?: SupportTicketStatus;
    category?: SupportCategory;
    OR?: Array<Record<string, unknown>>;
  } = {};
  if (isSupportStatus(params.status)) where.status = params.status;
  if (isSupportCategory(params.category)) where.category = params.category;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  if (q) {
    const asNumber = parseTicketNumber(q) ?? (/^\d+$/.test(q) ? Number(q) : null);
    const or: Array<Record<string, unknown>> = [
      { subject: { contains: q, mode: "insensitive" } },
      { user: { email: { contains: q, mode: "insensitive" } } },
      { user: { name: { contains: q, mode: "insensitive" } } },
    ];
    if (asNumber && Number.isSafeInteger(asNumber)) or.push({ number: asNumber });
    where.OR = or;
  }
  const [total, rows] = await Promise.all([
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.findMany({
      where,
      orderBy: { lastActivityAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: { select: { name: true, email: true } },
      },
    }),
  ]);
  return {
    total,
    page,
    pageSize,
    items: rows.map((row) => ({
      publicNumber: formatTicketNumber(row.number),
      userName: row.user.name,
      userEmail: row.user.email,
      category: row.category,
      categoryLabel: CATEGORY_LABEL[row.category],
      subject: row.subject,
      status: row.status,
      awaitingStaff: row.awaitingStaff,
      createdAt: row.createdAt.toISOString(),
      lastActivityAt: row.lastActivityAt.toISOString(),
    })),
  };
}

async function loadAdminTicket(publicNumber: string) {
  const number = parseTicketNumber(publicNumber);
  if (!number) return null;
  return prisma.supportTicket.findFirst({
    where: { number },
    include: {
      user: { select: { id: true, name: true, email: true } },
      messages: { orderBy: { createdAt: "asc" }, select: messageSelect },
    },
  });
}

function toAdminDetail(row: NonNullable<Awaited<ReturnType<typeof loadAdminTicket>>>) {
  return {
    publicNumber: formatTicketNumber(row.number),
    userName: row.user.name,
    userEmail: row.user.email,
    category: row.category,
    categoryLabel: CATEGORY_LABEL[row.category],
    subject: row.subject,
    status: row.status,
    awaitingStaff: row.awaitingStaff,
    createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
    messages: row.messages.map((message) => ({
      id: message.id,
      authorRole: message.authorRole,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
      attachments: message.attachments,
    })),
  };
}

export async function getAdminTicket(publicNumber: string) {
  const row = await loadAdminTicket(publicNumber);
  if (!row) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  if (row.awaitingStaff) {
    await prisma.supportTicket.update({
      where: { id: row.id },
      data: { awaitingStaff: false },
    });
    row.awaitingStaff = false;
  }
  return toAdminDetail(row);
}

export async function replyAdminTicket(input: {
  staffUserId: string;
  publicNumber: string;
  message: unknown;
}) {
  const row = await loadAdminTicket(input.publicNumber);
  if (!row) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  if (row.status === "CLOSED") {
    throw new SupportServiceError("Kapalı talebe cevap için önce yeniden açın.", 409, "TICKET_CLOSED");
  }
  const message = sanitizeSupportText(input.message, MAX_MESSAGE);
  if (!message) throw new SupportServiceError("Mesaj zorunludur.", 400, "FIELDS_REQUIRED");
  const publicNumber = formatTicketNumber(row.number);

  await prisma.supportTicket.update({
    where: { id: row.id },
    data: {
      status: "ANSWERED",
      awaitingStaff: false,
      awaitingUser: true,
      lastActivityAt: new Date(),
      messages: {
        create: {
          authorId: input.staffUserId,
          authorRole: "STAFF",
          body: message,
        },
      },
    },
  });

  await deliverSupportMail(
    userReplyNoticeMail({
      to: row.user.email,
      publicNumber,
      name: row.user.name,
      subject: row.subject,
      reply: message,
    })
  );
  const copy = supportReplyCopyMail({
    publicNumber,
    userName: row.user.name,
    userEmail: row.user.email,
    subject: row.subject,
    reply: message,
  });
  if (copy) await deliverSupportMail(copy);

  try {
    await createPersonalNotice({
      userId: row.user.id,
      publicNumber,
      staffUserId: input.staffUserId,
    });
  } catch (err) {
    console.error(
      `[support] notification failed: ${publicNumber}`,
      err instanceof Error ? err.message : "error"
    );
  }

  const fresh = await loadAdminTicket(publicNumber);
  if (!fresh) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  return toAdminDetail(fresh);
}

export async function setAdminTicketStatus(publicNumber: string, status: unknown) {
  if (!isSupportStatus(status)) {
    throw new SupportServiceError("Durum geçersiz.", 400, "STATUS_INVALID");
  }
  const number = parseTicketNumber(publicNumber);
  if (!number) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  const existing = await prisma.supportTicket.findFirst({
    where: { number },
    select: { id: true, status: true },
  });
  if (!existing) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  await prisma.supportTicket.update({
    where: { id: existing.id },
    data: { status: status as SupportTicketStatus, lastActivityAt: new Date() },
  });
  const fresh = await loadAdminTicket(publicNumber);
  if (!fresh) throw new SupportServiceError("Talep bulunamadı.", 404, "TICKET_NOT_FOUND");
  return { item: toAdminDetail(fresh), previousStatus: existing.status as SupportStatusName };
}

export async function readAttachmentForActor(input: {
  userId: string;
  email?: string | null;
  attachmentId: string;
}) {
  const row = await prisma.supportAttachment.findUnique({
    where: { id: input.attachmentId },
    include: { message: { select: { ticket: { select: { userId: true } } } } },
  });
  if (!row) throw new SupportServiceError("Dosya bulunamadı.", 404, "ATTACHMENT_NOT_FOUND");
  if (row.message.ticket.userId !== input.userId) {
    const profile = await getUserAccessProfile(input.userId, input.email ?? null);
    if (!profile.isAdmin) {
      throw new SupportServiceError("Dosya bulunamadı.", 404, "ATTACHMENT_NOT_FOUND");
    }
  }
  return { fileName: row.fileName, mimeType: row.mimeType, data: Buffer.from(row.data) };
}
