import { describe, it, expect } from "vitest";
import {
  startOfLondonDayUTC,
  londonWallToUtc,
  londonDateKey,
  daysBetween,
  addDays,
} from "@/lib/time/london";
import { resolveRota } from "@/domain/rota/rotaEngine";
import { contractedMinutesForDay } from "@/domain/balance/contractedTarget";
import { rotaFor, DMBC_CONFIG } from "./_fixtures/rota";
import { computeMonth, chainPeriods, type EmployeeCalcInput } from "@/domain/balance/balanceEngine";
import { currentBalance } from "@/domain/balance/currentBalance";
import { entryWorkedMinutes, workedMinutesByDay, type RawTimeEntry } from "@/domain/time/clockState";
import { detectMissedClock } from "@/domain/flags/missedClock";
import { coreHoursBreachDays } from "@/domain/flags/coreHours";
import { wtrAverage } from "@/domain/wtr/wtrAverage";
import type { DayFact, DomainSchedule } from "@/domain/balance/types";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
};
const entry = (i: string, o: string | null, b = 0): RawTimeEntry => ({
  clock_in_at: i, clock_out_at: o, break_minutes: b,
});

describe("DST — autumn clocks-back (2026-10-25)", () => {
  it("computes day boundaries correctly across the GMT changeover", () => {
    // 24 Oct is BST → 00:00 local = 23:00 UTC previous day
    expect(startOfLondonDayUTC("2026-10-24").toISOString()).toBe("2026-10-23T23:00:00.000Z");
    // 25 Oct: midnight is still BST (change happens at 02:00) → 23:00 UTC prev day
    expect(startOfLondonDayUTC("2026-10-25").toISOString()).toBe("2026-10-24T23:00:00.000Z");
    // 26 Oct is GMT → 00:00 local = 00:00 UTC
    expect(startOfLondonDayUTC("2026-10-26").toISOString()).toBe("2026-10-26T00:00:00.000Z");
  });

  it("round-trips a wall-clock time back to the same date key", () => {
    const utc = londonWallToUtc("2026-10-25T09:30");
    expect(londonDateKey(utc)).toBe("2026-10-25");
  });
});

describe("rota — adversarial cycle checks", () => {
  it("flags a Saturday exactly 70 days out and rejects off-cycle ones", () => {
    // Group A (anchor 2026-07-11) is on duty again at +70 days (+10 weeks).
    expect(resolveRota(DMBC_CONFIG, "A", "2026-09-19", 444).kind).toBe("rota_saturday"); // +70
    expect(resolveRota(DMBC_CONFIG, "A", "2026-09-26", 444).kind).toBe("standard"); // +77 (Sat, off-cycle)
  });
  it("lets a holiday override the rota half-day (holiday wins → 0)", () => {
    // Config-driven: group A anchored 2026-07-11 ≡ the legacy anchor employee.
    const rota = rotaFor("A");
    expect(contractedMinutesForDay([fullTime], "2026-07-11", false, rota)).toBe(222); // rota Sat
    expect(contractedMinutesForDay([fullTime], "2026-07-11", true, rota)).toBe(0); // holiday wins
  });
});

describe("effective-dated schedule change MID-month", () => {
  const a: DomainSchedule = { ...fullTime, effective_from: "2026-07-01" };
  const b: DomainSchedule = { ...fullTime, effective_from: "2026-07-15", contracted_hours_per_week: 30 };
  it("uses the old rate before the change and the new rate on/after", () => {
    expect(contractedMinutesForDay([a, b], "2026-07-14", false)).toBe(444); // Tue, old 37h
    expect(contractedMinutesForDay([a, b], "2026-07-15", false)).toBe(360); // Wed, new 30h
  });
});

describe("balance — leaver mid-month & carry sequences", () => {
  it("counts only up to the leaving date within a month", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime], days: new Map(),
      employmentStart: "2026-07-01", employmentEnd: "2026-07-15",
    };
    // Mon–Fri in 1–15 Jul = 11 working days
    expect(computeMonth(input, "2026-07-01", "2026-07-31").contracted).toBe(11 * 444);
  });

  it("keeps true above capped through credit→deficit→credit", () => {
    const rows = chainPeriods([
      { period_start: "2026-01-01", period_end: "2026-01-31", contracted_minutes: 0, worked_minutes: 900 }, // +900
      { period_start: "2026-02-01", period_end: "2026-02-28", contracted_minutes: 500, worked_minutes: 0 }, // −500
      { period_start: "2026-03-01", period_end: "2026-03-31", contracted_minutes: 0, worked_minutes: 400 }, // +400
    ]);
    // working balance (uncapped in-month): 900 → 100 → 500
    // carry-out (credit-capped): 600 → 100 → 500
    // true (never capped): 900 → 400 → 800
    expect(rows.map((r) => r.capped_balance_minutes)).toEqual([900, 100, 500]);
    expect(rows.map((r) => r.closing_balance_minutes)).toEqual([600, 100, 500]);
    expect(rows.map((r) => r.true_balance_minutes)).toEqual([900, 400, 800]);
  });

  it("seeds from an opening carry", () => {
    const [row] = chainPeriods(
      [{ period_start: "2026-02-01", period_end: "2026-02-28", contracted_minutes: 100, worked_minutes: 100 }],
      { trueCarry: 300, cappedCarry: 300 },
    );
    expect(row.carried_over_minutes).toBe(300);
    expect(row.true_balance_minutes).toBe(300);
  });
});

describe("clock state — break edge cases", () => {
  it("clamps worked minutes to 0 when the break meets/exceeds the shift", () => {
    expect(entryWorkedMinutes(entry("2026-07-09T08:00:00Z", "2026-07-09T10:00:00Z", 120))).toBe(0);
    expect(entryWorkedMinutes(entry("2026-07-09T08:00:00Z", "2026-07-09T10:00:00Z", 999))).toBe(0);
  });
  it("sums split entries and ignores the open one", () => {
    const m = workedMinutesByDay([
      entry("2026-07-09T08:00:00Z", "2026-07-09T11:00:00Z"), // 180
      entry("2026-07-09T12:00:00Z", "2026-07-09T15:00:00Z"), // 180
      entry("2026-07-09T16:00:00Z", null), // open → ignored
    ]);
    expect(m.get("2026-07-09")).toBe(360);
  });
});

describe("flags — adversarial", () => {
  const base = {
    schedules: [fullTime], holidays: new Set<string>(), fullDayFlexi: new Set<string>(),
    employmentStart: "2026-01-01", employmentEnd: null as string | null,
  };
  it("flags a missed rota Saturday but never the comp Tuesday", () => {
    // Group A's rota Saturday lands on 2026-06-06 (−5 cycles from the anchor).
    const r = detectMissedClock({
      ...base, entries: [], todayKey: "2026-06-15", lookbackDays: 14, rota: rotaFor("A"),
    });
    expect(r.missingDays).toContain("2026-06-06"); // rota Sat, expected 3.7h, no entry
    expect(r.missingDays).not.toContain("2026-06-09"); // comp Tue, contracted 0
  });
  it("does not look back beyond the lookback window", () => {
    const r = detectMissedClock({ ...base, entries: [], todayKey: "2026-07-31", lookbackDays: 5 });
    expect(r.missingDays.every((d) => daysBetween(d, "2026-07-31") <= 5)).toBe(true);
  });
  it("core-hours breach respects exact window coverage", () => {
    const common = {
      rangeStart: "2026-07-09", rangeEnd: "2026-07-09", schedules: [fullTime],
      holidays: new Set<string>(), fullDayFlexi: new Set<string>(),
      coreStartMinutes: 600, coreEndMinutes: 960, employmentStart: "2026-01-01", employmentEnd: null,
    };
    // exactly covers 10:00–16:00 (BST 09:00 UTC → 17:00 BST out) → no breach
    expect(coreHoursBreachDays({ ...common, entries: [entry("2026-07-09T08:00:00Z", "2026-07-09T15:00:00Z")] })).toEqual([]);
    // one minute short on the end (15:59 BST = 14:59 UTC) → breach
    expect(coreHoursBreachDays({ ...common, entries: [entry("2026-07-09T08:00:00Z", "2026-07-09T14:59:00Z")] })).toEqual(["2026-07-09"]);
  });
  it("WTR window boundary is inclusive at the start, exclusive before it", () => {
    const ref = "2026-07-13";
    const startDay = addDays(ref, -(17 * 7 - 1)); // first day in window
    const inWindow = entry(`${startDay}T06:00:00Z`, `${startDay}T22:00:00Z`); // 16h
    const dayBefore = addDays(startDay, -1);
    const outOfWindow = entry(`${dayBefore}T06:00:00Z`, `${dayBefore}T22:00:00Z`);
    expect(wtrAverage([inWindow], ref).averageWeeklyHours).toBeCloseTo(16 / 17);
    expect(wtrAverage([outOfWindow], ref).averageWeeklyHours).toBe(0);
  });
});

describe("currentBalance — brand new vs one completed day", () => {
  it("is zero on the first day and reflects one completed deficit day after", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime], days: new Map<string, DayFact>(),
      employmentStart: "2026-07-06", employmentEnd: null,
    };
    // Day 1 (Mon 6 Jul): as-of yesterday (Sun 5th, non-working) → 0
    expect(currentBalance(input, "2026-07-06").cappedMinutes).toBe(0);
    // On Tue 7th: as-of Mon 6th, a working day with 0 worked → −444
    expect(currentBalance(input, "2026-07-07").cappedMinutes).toBe(-444);
  });
});
