/**
 * READ-ONLY diagnostics — no inserts/updates.
 */
import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

async function main() {
  const trials = await p.subscription.findMany({
    where: { isTrial: true },
    orderBy: { expiresAt: "desc" },
    take: 5,
    select: {
      userId: true,
      expiresAt: true,
      isTrial: true,
      plan: true,
      user: { select: { email: true, creditBalance: true, trialCreditsGranted: true } },
    },
  });
  console.log(
    "TRIALS",
    JSON.stringify(
      trials.map((t) => ({
        email: t.user.email,
        balance: t.user.creditBalance,
        granted: t.user.trialCreditsGranted,
        expiresAt: t.expiresAt.toISOString(),
        plan: t.plan,
      })),
      null,
      2
    )
  );

  // Recent DRAFT SavedCalculations that look like auto slots (no displayName)
  const drafts = await p.savedCalculation.findMany({
    where: { status: "DRAFT", displayName: null },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      id: true,
      userId: true,
      calculationType: true,
      createdAt: true,
      trialCreditConsumedAt: true,
      inputHash: true,
    },
  });
  console.log(
    "RECENT_NULL_NAME_DRAFTS",
    JSON.stringify(
      drafts.map((d) => ({
        id: d.id,
        type: d.calculationType,
        consumedAt: d.trialCreditConsumedAt,
        createdAt: d.createdAt.toISOString(),
        idLooksUuid: /^[0-9a-f-]{36}$/i.test(d.id),
      })),
      null,
      2
    )
  );

  // Count any trialCreditConsumedAt set
  const consumed = await p.savedCalculation.count({
    where: { trialCreditConsumedAt: { not: null } },
  });
  console.log("CONSUMED_COUNT", consumed);
}

main()
  .catch((e) => console.log("ERR", String(e.message ?? e).slice(0, 500)))
  .finally(() => p.$disconnect());
