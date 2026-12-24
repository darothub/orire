import { describe, expect, it } from "vitest";
import { dayLabel, listTime, sameDay } from "./chatTime";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
describe("chat times", () => {
  const now = at(2026, 12, 24, 9);
  it("labels days by calendar date, not by elapsed hours", () => {
    expect(dayLabel(at(2026, 12, 24, 0), now)).toBe("Today");
    expect(dayLabel(at(2026, 12, 23, 23), now)).toBe("Yesterday");
    expect(dayLabel(at(2026, 12, 20), now)).not.toMatch(/2026|day$/);
    expect(dayLabel(at(2025, 12, 20), now)).toMatch(/2025/);
  });
  it("shows a time today and a day before that", () => {
    expect(sameDay(at(2026, 12, 24, 1), now)).toBe(true);
    expect(listTime(at(2026, 12, 24, 8), now)).toMatch(/8/);
    expect(listTime(at(2026, 12, 23, 8), now)).toBe("Yesterday");
  });
});
