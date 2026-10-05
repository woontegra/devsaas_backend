import { describe, expect, it } from "vitest";

/** Saf kurallar — account password / license presentation */

function validateNewPassword(params: {
  current: string;
  next: string;
  confirm: string;
}): { ok: boolean; code?: string } {
  if (!params.current) return { ok: false, code: "CURRENT_REQUIRED" };
  if (!params.next || params.next.length < 8) return { ok: false, code: "INVALID_PASSWORD" };
  if (params.next !== params.confirm) return { ok: false, code: "CONFIRM_MISMATCH" };
  if (params.next === params.current) return { ok: false, code: "PASSWORD_SAME" };
  return { ok: true };
}

type LicenseView = {
  kind: "trial" | "monthly" | "yearly" | "other";
  statusLabel: string;
  cta: "upgrade" | "renew" | "none";
};

function presentLicense(params: {
  isTrial: boolean;
  plan: string | null;
  expiresAt: Date | null;
  creditsRemaining: number;
  now: Date;
}): LicenseView {
  const expired = params.expiresAt != null && params.expiresAt.getTime() <= params.now.getTime();
  if (params.isTrial) {
    if (expired) return { kind: "trial", statusLabel: "Süresi Doldu", cta: "upgrade" };
    if (params.creditsRemaining <= 0)
      return { kind: "trial", statusLabel: "Kredisi Tükendi", cta: "upgrade" };
    return { kind: "trial", statusLabel: "Aktif", cta: "upgrade" };
  }
  const p = (params.plan ?? "").toLowerCase();
  const kind = p === "monthly" ? "monthly" : p === "yearly" ? "yearly" : "other";
  if (expired) return { kind, statusLabel: "Süresi Doldu", cta: "renew" };
  const daysLeft =
    params.expiresAt != null
      ? Math.ceil((params.expiresAt.getTime() - params.now.getTime()) / 86400000)
      : 999;
  if (daysLeft <= 7) return { kind, statusLabel: "Süresi Yaklaşıyor", cta: "renew" };
  return { kind, statusLabel: "Aktif", cta: "renew" };
}

describe("change password validation", () => {
  it("19) geçerli yeni parola", () => {
    expect(
      validateNewPassword({ current: "eski-sifre1", next: "yeni-sifre1", confirm: "yeni-sifre1" })
    ).toEqual({ ok: true });
  });
  it("20/21/22) reject cases", () => {
    expect(validateNewPassword({ current: "", next: "yeni-sifre1", confirm: "yeni-sifre1" }).code).toBe(
      "CURRENT_REQUIRED"
    );
    expect(
      validateNewPassword({ current: "eski", next: "yeni-sifre1", confirm: "farkli" }).code
    ).toBe("CONFIRM_MISMATCH");
    expect(
      validateNewPassword({ current: "ayni-sifre", next: "ayni-sifre", confirm: "ayni-sifre" }).code
    ).toBe("PASSWORD_SAME");
    expect(validateNewPassword({ current: "eski", next: "short", confirm: "short" }).code).toBe(
      "INVALID_PASSWORD"
    );
  });
});

describe("license presentation", () => {
  const now = new Date("2026-10-01T12:00:00.000Z");
  it("9) trial aktif", () => {
    const v = presentLicense({
      isTrial: true,
      plan: "credit",
      expiresAt: new Date("2026-10-08T00:00:00.000Z"),
      creditsRemaining: 13,
      now,
    });
    expect(v).toEqual({ kind: "trial", statusLabel: "Aktif", cta: "upgrade" });
  });
  it("10) trial kredi 0", () => {
    expect(
      presentLicense({
        isTrial: true,
        plan: "credit",
        expiresAt: new Date("2026-10-08T00:00:00.000Z"),
        creditsRemaining: 0,
        now,
      }).statusLabel
    ).toBe("Kredisi Tükendi");
  });
  it("11) trial süre 0", () => {
    expect(
      presentLicense({
        isTrial: true,
        plan: "credit",
        expiresAt: new Date("2026-09-01T00:00:00.000Z"),
        creditsRemaining: 5,
        now,
      }).statusLabel
    ).toBe("Süresi Doldu");
  });
  it("12/13) monthly/yearly aktif", () => {
    expect(
      presentLicense({
        isTrial: false,
        plan: "monthly",
        expiresAt: new Date("2026-11-01T00:00:00.000Z"),
        creditsRemaining: 0,
        now,
      })
    ).toEqual({ kind: "monthly", statusLabel: "Aktif", cta: "renew" });
    expect(
      presentLicense({
        isTrial: false,
        plan: "yearly",
        expiresAt: new Date("2027-10-01T00:00:00.000Z"),
        creditsRemaining: 0,
        now,
      }).kind
    ).toBe("yearly");
  });
  it("14) paid expired", () => {
    expect(
      presentLicense({
        isTrial: false,
        plan: "monthly",
        expiresAt: new Date("2026-09-01T00:00:00.000Z"),
        creditsRemaining: 0,
        now,
      }).statusLabel
    ).toBe("Süresi Doldu");
  });
});
