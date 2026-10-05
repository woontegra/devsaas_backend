import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { licenseProvisionAuth } from "../../middleware/licenseProvisionAuth.js";
import type { ExistingSubscription } from "./saasProvisionDomain.js";
import {
  provisionAktueryaSaas,
  type ApplyProvisionInput,
  type ProvisionLedgerRow,
  type ProvisionUserRecord,
  type SaasProvisionRepository,
} from "./saasProvisionService.js";

const NOW = new Date("2026-10-01T15:00:00.000Z");
const TODAY_NOON = "2026-10-01T12:00:00.000Z";
const MONTH_END = "2026-11-01T12:00:00.000Z";
const YEAR_END = "2027-10-01T12:00:00.000Z";

class MemoryRepo implements SaasProvisionRepository {
  users: ProvisionUserRecord[] = [];
  orders: ProvisionLedgerRow[] = [];
  savedCalculationIds: string[] = ["calc-1"];
  demoIdentities = ["demo@aktuerya.test"];
  private n = 0;

  async findByOrderId(externalOrderId: string) {
    return this.orders.find((row) => row.externalOrderId === externalOrderId) ?? null;
  }

  async findUserByEmail(email: string) {
    return this.users.find((user) => user.email.toLowerCase() === email.toLowerCase()) ?? null;
  }

  async isPhoneUsedByOther() {
    return false;
  }

  async apply(input: ApplyProvisionInput) {
    const prior = await this.findByOrderId(input.externalOrderId);
    if (prior) return { row: prior, replay: true };

    this.n += 1;
    if (!input.decision.subscriptionId) {
      const userId = `user-${this.n}`;
      const subscriptionId = `sub-${this.n}`;
      this.users.push({
        id: userId,
        email: input.email,
        passwordHash: input.passwordHash ?? "",
        name: input.customerName,
        status: "ACTIVE",
        deletedAt: null,
        creditBalance: 0,
        phoneNormalized: input.phoneNormalized,
        subscription: {
          id: subscriptionId,
          plan: input.plan,
          isTrial: false,
          startsAt: input.decision.startsAt,
          expiresAt: input.decision.expiresAt,
        },
      });
      const row = ledger(input, userId, subscriptionId);
      this.orders.push(row);
      return { row, replay: false };
    }

    const user = this.users.find((item) => item.subscription?.id === input.decision.subscriptionId);
    if (!user?.subscription) throw new Error("missing subscription");
    user.subscription.plan = input.plan;
    user.subscription.isTrial = false;
    user.subscription.startsAt = input.decision.startsAt;
    user.subscription.expiresAt = input.decision.expiresAt;
    if (input.decision.zeroTrialCredits) user.creditBalance = 0;
    const row = ledger(input, user.id, user.subscription.id);
    this.orders.push(row);
    return { row, replay: false };
  }
}

function ledger(input: ApplyProvisionInput, userId: string, subscriptionId: string): ProvisionLedgerRow {
  return {
    externalOrderId: input.externalOrderId,
    userId,
    subscriptionId,
    plan: input.plan,
    result: input.decision.result,
    startsAt: input.decision.startsAt,
    expiresAt: input.decision.expiresAt,
    paidAt: input.paidAt,
  };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    externalOrderId: "order-1",
    customerName: "Ayşe Yılmaz",
    customerEmail: "Ayse@Aktuerya.test",
    customerPhone: "05320000000",
    plan: "monthly" as const,
    paidAt: new Date("2026-10-01T10:00:00.000Z"),
    ...overrides,
  };
}

function seedUser(repo: MemoryRepo, subscription: ExistingSubscription, extra: Partial<ProvisionUserRecord> = {}) {
  repo.users.push({
    id: "user-existing",
    email: "ayse@aktuerya.test",
    passwordHash: "stored-hash",
    name: "Ayşe",
    status: "ACTIVE",
    deletedAt: null,
    creditBalance: 10,
    phoneNormalized: "+905320000000",
    subscription,
    ...extra,
  });
}

async function listen(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const started = app.listen(0, () => resolve(started));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe("AKTUERYA_SAAS provision", () => {
  const previousSecret = process.env.AKTUERYA_LICENSE_PROVISION_SECRET;

  afterEach(() => {
    if (previousSecret === undefined) delete process.env.AKTUERYA_LICENSE_PROVISION_SECRET;
    else process.env.AKTUERYA_LICENSE_PROVISION_SECRET = previousSecret;
  });

  it("creates a monthly user and can send the first-access mail without changing a later replay", async () => {
    const repo = new MemoryRepo();
    const mails: string[] = [];
    const created = await provisionAktueryaSaas(request(), {
      repository: repo,
      now: NOW,
      sendFirstAccessMail: async (email) => {
        mails.push(email);
        return true;
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.result).toBe("CREATED");
    expect(created.plan).toBe("monthly");
    expect(created.startsAt).toBe(TODAY_NOON);
    expect(created.expiresAt).toBe(MONTH_END);
    expect(created.mailSent).toBe(true);
    expect(mails).toEqual(["ayse@aktuerya.test"]);
    expect(repo.users[0]?.passwordHash).not.toBe("");
    expect(repo.users[0]?.passwordHash).not.toBe("stored-hash");
    expect(repo.users[0]?.subscription?.isTrial).toBe(false);

    const replay = await provisionAktueryaSaas(request({ plan: "yearly", licenseDays: 999 }), {
      repository: repo,
      now: new Date("2027-01-01T00:00:00.000Z"),
      sendFirstAccessMail: async () => {
        throw new Error("mail must not run");
      },
    });
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.expiresAt).toBe(MONTH_END);
    expect(replay.mailSent).toBe(false);
    expect(repo.orders).toHaveLength(1);
    expect(repo.users).toHaveLength(1);
  });

  it("opens a yearly window for a new user", async () => {
    const repo = new MemoryRepo();
    const result = await provisionAktueryaSaas(request({ plan: "yearly", externalOrderId: "year-1" }), {
      repository: repo,
      now: NOW,
      sendFirstAccessMail: async () => false,
    });
    expect(result.ok && result.expiresAt).toBe(YEAR_END);
    expect(result.ok && result.plan).toBe("yearly");
  });

  it("converts a demo user on the same account and keeps password and calculations", async () => {
    const repo = new MemoryRepo();
    seedUser(repo, {
      id: "sub-demo",
      plan: "monthly",
      isTrial: true,
      startsAt: new Date("2026-09-24T12:00:00.000Z"),
      expiresAt: new Date("2026-10-08T12:00:00.000Z"),
    });
    const mails: string[] = [];
    const result = await provisionAktueryaSaas(request({ plan: "yearly", externalOrderId: "convert-1" }), {
      repository: repo,
      now: NOW,
      sendFirstAccessMail: async (email) => {
        mails.push(email);
        return true;
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result).toBe("CONVERTED");
    expect(result.userId).toBe("user-existing");
    expect(result.startsAt).toBe(TODAY_NOON);
    expect(result.expiresAt).toBe(YEAR_END);
    expect(mails).toEqual([]);
    const user = repo.users[0];
    expect(user?.passwordHash).toBe("stored-hash");
    expect(user?.creditBalance).toBe(0);
    expect(user?.subscription?.isTrial).toBe(false);
    expect(user?.subscription?.plan).toBe("yearly");
    expect(user?.phoneNormalized).toBe("+905320000000");
    expect(repo.savedCalculationIds).toEqual(["calc-1"]);
    expect(repo.demoIdentities).toEqual(["demo@aktuerya.test"]);
  });

  it("extends an active paid subscription from its current expiresAt", async () => {
    const repo = new MemoryRepo();
    const startsAt = new Date("2026-01-15T12:00:00.000Z");
    const expiresAt = new Date("2026-12-15T12:00:00.000Z");
    seedUser(repo, {
      id: "sub-paid",
      plan: "monthly",
      isTrial: false,
      startsAt,
      expiresAt,
    }, { creditBalance: 0 });
    const result = await provisionAktueryaSaas(request({ plan: "yearly", externalOrderId: "renew-1" }), {
      repository: repo,
      now: NOW,
      sendFirstAccessMail: async () => true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result).toBe("RENEWED");
    expect(result.startsAt).toBe(startsAt.toISOString());
    expect(result.expiresAt).toBe("2027-12-15T12:00:00.000Z");
    expect(repo.users[0]?.passwordHash).toBe("stored-hash");
    expect(repo.users).toHaveLength(1);
  });

  it("restarts an expired subscription from today", async () => {
    const repo = new MemoryRepo();
    seedUser(repo, {
      id: "sub-expired",
      plan: "yearly",
      isTrial: false,
      startsAt: new Date("2025-09-01T12:00:00.000Z"),
      expiresAt: new Date("2026-09-01T12:00:00.000Z"),
    }, { creditBalance: 0 });
    const result = await provisionAktueryaSaas(request({ externalOrderId: "expired-1" }), {
      repository: repo,
      now: NOW,
      sendFirstAccessMail: async () => true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result).toBe("RENEWED");
    expect(result.startsAt).toBe(TODAY_NOON);
    expect(result.expiresAt).toBe(MONTH_END);
    expect(repo.users[0]?.passwordHash).toBe("stored-hash");
    expect(repo.users).toHaveLength(1);
  });

  it("matches email case-insensitively", async () => {
    const repo = new MemoryRepo();
    seedUser(repo, {
      id: "sub-paid",
      plan: "monthly",
      isTrial: false,
      startsAt: new Date("2026-08-01T12:00:00.000Z"),
      expiresAt: new Date("2026-11-01T12:00:00.000Z"),
    }, { email: "AYSE@aktuerya.test", creditBalance: 0 });
    const result = await provisionAktueryaSaas(
      request({ customerEmail: "ayse@aktuerya.test", externalOrderId: "case-1", plan: "monthly" }),
      { repository: repo, now: NOW, sendFirstAccessMail: async () => true }
    );
    expect(result.ok && result.result).toBe("RENEWED");
    expect(repo.users).toHaveLength(1);
  });

  it("rejects a missing or wrong provision secret", async () => {
    const app = express();
    app.use(express.json());
    app.post("/internal/license/saas-provision", licenseProvisionAuth, (_req, res) => {
      res.json({ ok: true, provisionStatus: "COMPLETED" });
    });
    const server = await listen(app);

    delete process.env.AKTUERYA_LICENSE_PROVISION_SECRET;
    const missing = await fetch(`${server.url}/internal/license/saas-provision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-api-key": "secret" },
      body: JSON.stringify({}),
    });
    expect(missing.status).toBe(503);

    process.env.AKTUERYA_LICENSE_PROVISION_SECRET = "correct-secret";
    const wrong = await fetch(`${server.url}/internal/license/saas-provision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-api-key": "wrong-secret" },
      body: JSON.stringify({ externalOrderId: "x" }),
    });
    expect(wrong.status).toBe(401);
    const wrongBody = (await wrong.json()) as { code?: string };
    expect(wrongBody.code).toBe("UNAUTHORIZED");

    const ok = await fetch(`${server.url}/internal/license/saas-provision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-api-key": "correct-secret" },
      body: JSON.stringify({}),
    });
    expect(ok.status).toBe(200);

    await server.close();
  });
});
