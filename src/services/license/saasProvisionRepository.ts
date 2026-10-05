import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import type { SaasPlan } from "./saasProvisionDomain.js";
import type {
  ApplyProvisionInput,
  ProvisionLedgerRow,
  ProvisionUserRecord,
  SaasProvisionRepository,
} from "./saasProvisionService.js";

function toRow(row: {
  externalOrderId: string;
  userId: string;
  subscriptionId: string;
  plan: string;
  result: string;
  startsAt: Date;
  expiresAt: Date;
  paidAt: Date;
}): ProvisionLedgerRow {
  return {
    externalOrderId: row.externalOrderId,
    userId: row.userId,
    subscriptionId: row.subscriptionId,
    plan: row.plan as SaasPlan,
    result: row.result as ProvisionLedgerRow["result"],
    startsAt: row.startsAt,
    expiresAt: row.expiresAt,
    paidAt: row.paidAt,
  };
}

export function createPrismaSaasProvisionRepository(): SaasProvisionRepository {
  return {
    async findByOrderId(externalOrderId) {
      const row = await prisma.licenseProvision.findUnique({ where: { externalOrderId } });
      return row ? toRow(row) : null;
    },

    async findUserByEmail(email) {
      const user = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          name: true,
          status: true,
          deletedAt: true,
          creditBalance: true,
          phoneNormalized: true,
          subscriptions: {
            orderBy: { expiresAt: "desc" },
            take: 1,
            select: { id: true, plan: true, isTrial: true, startsAt: true, expiresAt: true },
          },
        },
      });
      if (!user) return null;
      const subscription = user.subscriptions[0] ?? null;
      return {
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        name: user.name,
        status: user.status,
        deletedAt: user.deletedAt,
        creditBalance: user.creditBalance,
        phoneNormalized: user.phoneNormalized,
        subscription,
      } satisfies ProvisionUserRecord;
    },

    async isPhoneUsedByOther(phone, userId) {
      const row = await prisma.user.findFirst({
        where: {
          phoneNormalized: phone,
          ...(userId ? { NOT: { id: userId } } : {}),
        },
        select: { id: true },
      });
      return Boolean(row);
    },

    async apply(input) {
      try {
        return await prisma.$transaction(async (tx) => {
          const prior = await tx.licenseProvision.findUnique({
            where: { externalOrderId: input.externalOrderId },
          });
          if (prior) return { row: toRow(prior), replay: true };

          const subscriptionId = await writeSubscription(tx, input);
          const created = await tx.licenseProvision.create({
            data: {
              externalOrderId: input.externalOrderId,
              userId: subscriptionId.userId,
              subscriptionId: subscriptionId.subscriptionId,
              plan: input.plan,
              result: input.decision.result,
              startsAt: subscriptionId.startsAt,
              expiresAt: subscriptionId.expiresAt,
              paidAt: input.paidAt,
            },
          });
          return { row: toRow(created), replay: false };
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          const prior = await prisma.licenseProvision.findUnique({
            where: { externalOrderId: input.externalOrderId },
          });
          if (prior) return { row: toRow(prior), replay: true };
        }
        throw err;
      }
    },
  };
}

async function writeSubscription(
  tx: Prisma.TransactionClient,
  input: ApplyProvisionInput
): Promise<{ userId: string; subscriptionId: string; startsAt: Date; expiresAt: Date }> {
  const { decision } = input;
  if (!decision.subscriptionId) {
    const user = await tx.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash ?? "",
        name: input.customerName,
        role: "USER",
        status: "ACTIVE",
        phoneNormalized: input.phoneNormalized,
        creditBalance: 0,
        subscriptions: {
          create: {
            plan: input.plan,
            startsAt: decision.startsAt,
            expiresAt: decision.expiresAt,
            isTrial: false,
          },
        },
      },
      select: {
        id: true,
        subscriptions: { select: { id: true, startsAt: true, expiresAt: true }, take: 1 },
      },
    });
    const sub = user.subscriptions[0];
    if (!sub || !input.passwordHash) {
      throw new Error("Provision kullanıcısı oluşturulamadı.");
    }
    return {
      userId: user.id,
      subscriptionId: sub.id,
      startsAt: sub.startsAt,
      expiresAt: sub.expiresAt,
    };
  }

  const current = await tx.subscription.findUnique({
    where: { id: decision.subscriptionId },
    select: { userId: true },
  });
  if (!current) {
    throw new Error("Abonelik bulunamadı.");
  }

  const updated = await tx.subscription.update({
    where: { id: decision.subscriptionId },
    data: {
      plan: input.plan,
      isTrial: false,
      startsAt: decision.startsAt,
      expiresAt: decision.expiresAt,
    },
    select: { id: true, userId: true, startsAt: true, expiresAt: true },
  });

  if (decision.zeroTrialCredits) {
    await tx.user.update({
      where: { id: current.userId },
      data: { creditBalance: 0 },
    });
  }

  return {
    userId: updated.userId,
    subscriptionId: updated.id,
    startsAt: updated.startsAt,
    expiresAt: updated.expiresAt,
  };
}
