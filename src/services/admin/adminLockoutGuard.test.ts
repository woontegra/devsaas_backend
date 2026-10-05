import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const count = vi.fn();
const findMany = vi.fn();

vi.mock("../../prisma/index.js", () => ({
  prisma: {
    user: { findFirst, count, findMany },
  },
}));

vi.mock("../subscriptionAccessService.js", () => ({
  resolveIsAdmin: ({ role }: { role: string; email: string | null }) => role === "ADMIN",
}));

describe("adminLockoutGuard", () => {
  beforeEach(() => {
    findFirst.mockReset();
    count.mockReset();
    findMany.mockReset();
    process.env.ADMIN_USER_EMAILS = "";
  });

  it("blocks self demote/deactivate", async () => {
    findFirst.mockResolvedValue({
      id: "admin-1",
      email: "a@test.com",
      role: "ADMIN",
      status: "ACTIVE",
    });
    const { assertCanDemoteOrDeactivateAdmin } = await import("./adminLockoutGuard.js");
    await expect(
      assertCanDemoteOrDeactivateAdmin({
        actorUserId: "admin-1",
        targetUserId: "admin-1",
        nextStatus: "PASSIVE",
      })
    ).rejects.toMatchObject({ code: "SELF_LOCKOUT_PREVENTED", status: 403 });
  });

  it("blocks last admin demote", async () => {
    findFirst.mockResolvedValue({
      id: "admin-2",
      email: "b@test.com",
      role: "ADMIN",
      status: "ACTIVE",
    });
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([]);
    const { assertCanDemoteOrDeactivateAdmin } = await import("./adminLockoutGuard.js");
    await expect(
      assertCanDemoteOrDeactivateAdmin({
        actorUserId: "admin-1",
        targetUserId: "admin-2",
        nextRole: "USER",
      })
    ).rejects.toMatchObject({ code: "LAST_ADMIN_PROTECTED", status: 403 });
  });

  it("allows demote when multiple admins", async () => {
    findFirst.mockResolvedValue({
      id: "admin-2",
      email: "b@test.com",
      role: "ADMIN",
      status: "ACTIVE",
    });
    count.mockResolvedValue(2);
    findMany.mockResolvedValue([]);
    const { assertCanDemoteOrDeactivateAdmin } = await import("./adminLockoutGuard.js");
    await expect(
      assertCanDemoteOrDeactivateAdmin({
        actorUserId: "admin-1",
        targetUserId: "admin-2",
        nextRole: "USER",
      })
    ).resolves.toBeUndefined();
  });
});
