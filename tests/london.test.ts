import { describe, it, expect } from "vitest";
import {
  addDays,
  calendarMonthOf,
  daysBetween,
  eachDay,
  londonDateKey,
  londonWeekday,
  startOfLondonDayUTC,
} from "@/lib/time/london";

describe("london date keys & GMT/BST", () => {
  it("keeps a late-evening GMT instant on the same day", () => {
    // January = GMT (offset 0)
    expect(londonDateKey(new Date("2026-01-15T23:30:00Z"))).toBe("2026-01-15");
  });

  it("rolls a late-evening summer instant into the next day (BST +1)", () => {
    // 23:30 UTC in July = 00:30 BST the following day
    expect(londonDateKey(new Date("2026-07-15T23:30:00Z"))).toBe("2026-07-16");
  });

  it("computes start-of-day in UTC differently across GMT and BST", () => {
    // Winter: 00:00 London == 00:00 UTC
    expect(startOfLondonDayUTC("2026-01-15").toISOString()).toBe(
      "2026-01-15T00:00:00.000Z",
    );
    // Summer: 00:00 London == 23:00 UTC previous day
    expect(startOfLondonDayUTC("2026-07-15").toISOString()).toBe(
      "2026-07-14T23:00:00.000Z",
    );
  });

  it("handles the spring-forward boundary (BST begins 2026-03-29)", () => {
    // 00:00 London on the transition day is still GMT that instant
    expect(startOfLondonDayUTC("2026-03-29").toISOString()).toBe(
      "2026-03-29T00:00:00.000Z",
    );
    // The day after is fully BST
    expect(startOfLondonDayUTC("2026-03-30").toISOString()).toBe(
      "2026-03-29T23:00:00.000Z",
    );
  });
});

describe("weekday & date arithmetic", () => {
  it("returns correct weekdays", () => {
    expect(londonWeekday("2026-07-09")).toBe("thu");
    expect(londonWeekday("2026-07-11")).toBe("sat");
    expect(londonWeekday("2026-07-14")).toBe("tue");
  });

  it("adds and diffs days across a month boundary and across DST", () => {
    expect(addDays("2026-07-11", 35)).toBe("2026-08-15");
    expect(addDays("2026-07-11", -35)).toBe("2026-06-06");
    expect(daysBetween("2026-07-11", "2026-08-15")).toBe(35);
    // Spanning the spring-forward weekend is still whole days
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
  });

  it("computes calendar month ranges and day lists", () => {
    expect(calendarMonthOf("2026-07-09")).toEqual({
      start: "2026-07-01",
      end: "2026-07-31",
    });
    expect(calendarMonthOf("2026-02-10").end).toBe("2026-02-28");
    expect(eachDay("2026-07-06", "2026-07-10")).toHaveLength(5);
  });
});
