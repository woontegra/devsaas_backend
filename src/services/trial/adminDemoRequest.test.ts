import { describe, expect, it } from "vitest";
import { mapAdminDemoRequest } from "./demoRequestService.js";

describe("admin demo requests", () => {
  it("shows the form name, email and phone from the existing demo identity", () => {
    const item = mapAdminDemoRequest({
      id: "demo-1",
      emailNormalized: "ada@example.com",
      phoneNormalized: "+905321112233",
      userId: "user-1",
      createdAt: new Date("2026-10-04T12:00:00.000Z"),
      user: {
        name: "Ada Yılmaz",
        email: "ada@example.com",
        phoneNormalized: "+905321112233",
        creditBalance: 10,
        trialCreditsGranted: 10,
        isTrial: true,
        expiresAt: new Date("2026-10-11T12:00:00.000Z"),
      },
    });
    expect(item.name).toBe("Ada Yılmaz");
    expect(item.email).toBe("ada@example.com");
    expect(item.phone).toBe("+905321112233");
    expect(item.userId).toBe("user-1");
    expect(item.isTrial).toBe(true);
    expect(item.trialCreditsGranted).toBe(10);
  });
});
