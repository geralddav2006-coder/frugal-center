import { describe, expect, it } from "vitest";
import { isChristmasSeason } from "@/lib/season";

describe("Christmas theme window", () => {
  it("runs from Nov 15 through Dec 31, Massachusetts time", () => {
    expect(isChristmasSeason(new Date("2026-11-14T12:00:00-05:00"))).toBe(false);
    expect(isChristmasSeason(new Date("2026-11-15T00:30:00-05:00"))).toBe(true);
    expect(isChristmasSeason(new Date("2026-12-25T12:00:00-05:00"))).toBe(true);
    expect(isChristmasSeason(new Date("2026-12-31T23:30:00-05:00"))).toBe(true);
    expect(isChristmasSeason(new Date("2027-01-01T00:30:00-05:00"))).toBe(false);
    expect(isChristmasSeason(new Date("2027-07-04T12:00:00-04:00"))).toBe(false);
  });
});
