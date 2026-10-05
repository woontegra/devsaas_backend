import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import { authRateLimit } from "./authRateLimit.js";

describe("auth rate limit", () => {
  const app = express();
  app.use(express.json());
  app.post("/auth/forgot-password", authRateLimit, (_req, res) => {
    res.json({ ok: true });
  });
  app.post("/auth/reset-password", authRateLimit, (_req, res) => {
    res.json({ ok: true });
  });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it("blocks the 21st forgot-password request from the same client", async () => {
    let last = 0;
    for (let i = 0; i < 20; i += 1) {
      const res = await fetch(`http://127.0.0.1:${port}/auth/forgot-password`, { method: "POST" });
      last = res.status;
    }
    expect(last).toBe(200);
    const blocked = await fetch(`http://127.0.0.1:${port}/auth/forgot-password`, { method: "POST" });
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { error?: string };
    expect(body.error).toBe("Too many authentication attempts. Try again later.");
  });
});
