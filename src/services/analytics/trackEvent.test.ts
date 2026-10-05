import { describe, expect, it, vi, beforeEach } from "vitest";

const create = vi.fn();

vi.mock("../../prisma/index.js", () => ({
  prisma: {
    analyticsEvent: { create },
  },
}));

describe("trackEvent", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({ id: "e1" });
  });

  it("strips blocked PII keys from props", async () => {
    const { trackEvent } = await import("./trackEvent.js");
    await trackEvent({
      type: "LOGIN",
      userId: "u1",
      props: {
        calculationType: "TRAFFIC_DEATH",
        password: "secret",
        draft: { huge: true },
        birthDate: "1990-01-01",
      },
    });
    expect(create).toHaveBeenCalledTimes(1);
    const arg = create.mock.calls[0][0].data;
    expect(arg.props).toEqual({ calculationType: "TRAFFIC_DEATH" });
    expect(arg.props.password).toBeUndefined();
    expect(arg.props.draft).toBeUndefined();
  });

  it("does not throw when prisma fails", async () => {
    create.mockRejectedValueOnce(new Error("db down"));
    const { trackEvent } = await import("./trackEvent.js");
    await expect(
      trackEvent({ type: "LOGOUT", userId: "u1" })
    ).resolves.toBeUndefined();
  });
});
