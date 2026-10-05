import { describe, expect, it } from "vitest";
import { formatDurationSeconds } from "./adminDashboardService.js";

describe("formatDurationSeconds", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDurationSeconds(12)).toBe("12 sn");
    expect(formatDurationSeconds(47 * 60)).toBe("47 dk");
    expect(formatDurationSeconds(72 * 60)).toBe("1 sa 12 dk");
    expect(formatDurationSeconds(3 * 3600)).toBe("3 sa");
  });
});
