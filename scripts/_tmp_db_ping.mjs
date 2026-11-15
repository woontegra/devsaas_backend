import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
try {
  const r = await p.$queryRaw`SELECT 1 as ok`;
  console.log("DB_OK", JSON.stringify(r));
  const col = await p.$queryRaw`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='SavedCalculation' AND column_name='trialCreditConsumedAt'
  `;
  console.log("COL", JSON.stringify(col));
} catch (e) {
  console.log("DB_ERR", String(e?.message ?? e).slice(0, 400));
} finally {
  await p.$disconnect();
}
