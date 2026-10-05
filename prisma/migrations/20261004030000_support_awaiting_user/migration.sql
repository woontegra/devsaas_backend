-- Kullanıcı tarafı okunmamış admin cevabı. awaitingStaff admin rozeti olarak kalır.
-- Bu dosya hazırlandı; Railway/production'a uygulanmaz.

ALTER TABLE "SupportTicket" ADD COLUMN "awaitingUser" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "SupportTicket_userId_awaitingUser_idx" ON "SupportTicket"("userId", "awaitingUser");
