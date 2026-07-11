import { describe, it, expect } from "vitest";
import { detectMissedClock } from "@/domain/flags/missedClock";
import { coreHoursBreachDays } from "@/domain/flags/coreHours";
import { wtrAverage } from "@/domain/wtr/wtrAverage";
import { buildCalendarMonth } from "@/domain/calendar/calendarModel";
import type { DomainSchedule } from "@/domain/balance/types";
import type { RawTimeEntry } from "@/domain/time/clockState";
import { rotaFor } from "./_fixtures/rota";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
  rota_anchor_saturday: null,
};

const entry = (
  clock_in_at: string,
  clock_out_at: string | null,
  break_minutes = 0,
): RawTimeEntry => ({ clock_in_at, clock_out_at, break_minutes });

describe("detectMissedClock", () => {
  const base = {
    todayKey: "2026-07-13", // a Monday
    schedules: [fullTime],
    holidays: new Set<string>(),
    fullDayFlexi: new Set<string>(),
    employmentStart: "2026-01-01",
    employmentEnd: null,
    lookbackDays: 10,
  };

  it("flags an open session from a previous day", () => {
    const r = detectMissedClock({
      ...base,
      entries: [entry("2026-07-10T08:00:00Z", null)], // never clocked out Fri
    });
    expect(r.openFromPriorDay).toBe(true);
  });

  it("flags a past working day with no clock-in", () => {
    // Thu 9 & Fri 10 July are working days with no entries → missed.
    const r = detectMissedClock({ ...base, entries: [] });
    expect(r.missingDays).toContain("2026-07-09");
    expect(r.missingDays).toContain("2026-07-10");
    expect(r.missingDays).not.toContain("2026-07-11"); // Saturday, non-working
  });

  it("does not flag holidays, or approved full-day flexi", () => {
    const r = detectMissedClock({
      ...base,
      entries: [],
      holidays: new Set(["2026-07-09"]),
      fullDayFlexi: new Set(["2026-07-10"]),
    });
    expect(r.missingDays).not.toContain("2026-07-09"); // holiday
    expect(r.missingDays).not.toContain("2026-07-10"); // full-day flexi
  });

  it("does not flag today itself", () => {
    const r = detectMissedClock({ ...base, entries: [] });
    expect(r.missingDays).not.toContain("2026-07-13");
  });
});

describe("coreHoursBreachDays", () => {
  const base = {
    rangeStart: "2026-07-09",
    rangeEnd: "2026-07-09", // Thursday, a working day
    schedules: [fullTime],
    holidays: new Set<string>(),
    fullDayFlexi: new Set<string>(),
    coreStartMinutes: 10 * 60, // 10:00
    coreEndMinutes: 16 * 60, // 16:00
    employmentStart: "2026-01-01",
    employmentEnd: null,
  };

  it("flags a day whose coverage misses the core window", () => {
    // In 09:00, out 15:00 BST → leaves before 16:00 core end. (UTC = 08:00/14:00)
    const r = coreHoursBreachDays({
      ...base,
      entries: [entry("2026-07-09T08:00:00Z", "2026-07-09T14:00:00Z")],
    });
    expect(r).toEqual(["2026-07-09"]);
  });

  it("does not flag a day that fully covers the window", () => {
    // In 08:00, out 17:00 BST (UTC 07:00/16:00) → covers 10:00–16:00.
    const r = coreHoursBreachDays({
      ...base,
      entries: [entry("2026-07-09T07:00:00Z", "2026-07-09T16:00:00Z")],
    });
    expect(r).toEqual([]);
  });

  it("returns nothing when no core window is configured", () => {
    expect(
      coreHoursBreachDays({ ...base, coreStartMinutes: null, coreEndMinutes: null, entries: [] }),
    ).toEqual([]);
  });

  it("does not flag a day with no entries (that is a missed clock-in)", () => {
    expect(coreHoursBreachDays({ ...base, entries: [] })).toEqual([]);
  });
});

describe("wtrAverage", () => {
  // Helper: N hours as a single-day entry on a given date.
  const hours = (dateKey: string, h: number) =>
    entry(`${dateKey}T06:00:00Z`, `${dateKey}T${String(6 + h).padStart(2, "0")}:00:00Z`);

  it("averages worked hours over a 17-week window", () => {
    // 16h on the Monday of each of 17 weeks → 16h weekly average.
    const entries: RawTimeEntry[] = [];
    for (let w = 0; w < 17; w++) {
      const day = new Date(Date.UTC(2026, 6, 13) - w * 7 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      entries.push(hours(day, 16));
    }
    const r = wtrAverage(entries, "2026-07-13");
    expect(r.averageWeeklyHours).toBeCloseTo(16);
    expect(r.level).toBe("ok");
  });

  it("classifies ok / approaching / exceeding by weekly average", () => {
    // Use a 1-week window (Mon 7 Jul → Mon 13 Jul) with per-day blocks.
    const week = ["2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10", "2026-07-11"];
    const opts = { weeks: 1 };

    const ok = week.map((d) => hours(d, 8)); // 40h
    expect(wtrAverage(ok, "2026-07-13", opts).level).toBe("ok");

    const approaching = [...week.map((d) => hours(d, 9)), hours("2026-07-12", 1)]; // 46h
    expect(wtrAverage(approaching, "2026-07-13", opts).level).toBe("approaching");

    const exceeding = week.map((d) => hours(d, 10)); // 50h
    expect(wtrAverage(exceeding, "2026-07-13", opts).level).toBe("exceeding");
  });

  it("excludes entries outside the window", () => {
    const old = hours("2026-01-01", 16); // long before the 17-week window
    expect(wtrAverage([old], "2026-07-13").averageWeeklyHours).toBe(0);
  });
});

describe("buildCalendarMonth", () => {
  it("marks rota days, holidays, flexi delta and bookings", () => {
    const days = buildCalendarMonth(
      {
        schedules: [fullTime],
        workedByDay: new Map([["2026-07-09", 480]]), // Thu worked 8h
        holidays: new Set(["2026-07-08"]),
        bookings: new Map([["2026-07-20", { hoursRequested: 3.7, status: "pending" }]]),
        employmentStart: "2026-01-01",
        employmentEnd: null,
        rota: rotaFor("A"), // config-driven rota (group A, anchored 2026-07-11)
      },
      "2026-07-15",
    );
    const by = (k: string) => days.find((d) => d.dateKey === k)!;

    expect(by("2026-07-11").rotaKind).toBe("rota_saturday");
    expect(by("2026-07-11").contractedMinutes).toBe(222);
    expect(by("2026-07-14").rotaKind).toBe("comp_tuesday");
    expect(by("2026-07-08").isHoliday).toBe(true);
    expect(by("2026-07-08").contractedMinutes).toBe(0);
    expect(by("2026-07-09").flexiDeltaMinutes).toBe(480 - 444); // +36
    expect(by("2026-07-20").booking).toEqual({ hoursRequested: 3.7, status: "pending" });
    expect(days).toHaveLength(31);
  });
});
