-- Destek talepleri + kişiye özel bildirim alanı
-- Bu dosya hazırlandı; Railway/production'a otomatik uygulanmaz. Onay bekler.

ALTER TABLE "Notification" ADD COLUMN "recipientUserId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "linkPath" TEXT;

CREATE INDEX "Notification_recipientUserId_status_publishedAt_idx" ON "Notification"("recipientUserId", "status", "publishedAt");

ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "SupportCategory" AS ENUM ('CALCULATION', 'TECHNICAL', 'LICENSE', 'SUGGESTION', 'OTHER');
CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'WAITING_FOR_USER', 'ANSWERED', 'RESOLVED', 'CLOSED');
CREATE TYPE "SupportAuthorRole" AS ENUM ('USER', 'STAFF');

CREATE SEQUENCE "SupportTicket_number_seq";

CREATE TABLE "SupportTicket" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL DEFAULT nextval('"SupportTicket_number_seq"'),
    "userId" TEXT NOT NULL,
    "category" "SupportCategory" NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
    "awaitingStaff" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

ALTER SEQUENCE "SupportTicket_number_seq" OWNED BY "SupportTicket"."number";

CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorRole" "SupportAuthorRole" NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SupportAttachment" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportAttachment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupportTicket_number_key" ON "SupportTicket"("number");
CREATE INDEX "SupportTicket_userId_lastActivityAt_idx" ON "SupportTicket"("userId", "lastActivityAt");
CREATE INDEX "SupportTicket_status_lastActivityAt_idx" ON "SupportTicket"("status", "lastActivityAt");
CREATE INDEX "SupportTicket_category_status_idx" ON "SupportTicket"("category", "status");
CREATE INDEX "SupportTicket_awaitingStaff_lastActivityAt_idx" ON "SupportTicket"("awaitingStaff", "lastActivityAt");
CREATE INDEX "SupportMessage_ticketId_createdAt_idx" ON "SupportMessage"("ticketId", "createdAt");
CREATE INDEX "SupportAttachment_messageId_idx" ON "SupportAttachment"("messageId");

ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupportAttachment" ADD CONSTRAINT "SupportAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "SupportMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
