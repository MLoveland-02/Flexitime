import { describe, it, expect } from "vitest";
import {
  FULL_TIME_HOURS_PER_WEEK,
  leaveYearFor,
  resolveEntitlement,
  proratedAnnualHours,
  remainingLeaveHours,
  type DomainEntitlement,
} from "@/domain/leave/entitlement";
import type { DomainSchedule } from "@/domain/balance/types";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
  rota_anchor_saturday: null,
};

// A calendar-year leave year (1 Jan – 31 Dec 2026); 365 days.
const YEAR_2026 = leaveYearFor("2026-06-15", 1, 1);
const ENTITLEMENT: DomainEntitlement = { effective_from: "2026-01-01", annual_hours: 259 }; // ~5 weeks × 37h

describe("leaveYearFor", () => {
  it("returns the calendar year for a 1 January start", () => {
    expect(YEAR_2026).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  });

  it("handles an April leave year straddling the calendar boundary", () => {
    // A date in Feb 2026 belongs to the leave year that began 1 Apr 2025.
    expect(leaveYearFor("2026-02-10", 4, 1)).toEqual({ start: "2025-04-01", end: "2026-03-31" });
    // A date in May 2026 belongs to the leave year that began 1 Apr 2026.
    expect(leaveYearFor("2026-05-10", 4, 1)).toEqual({ start: "2026-04-01", end: "2027-03-31" });
  });
});

describe("resolveEntitlement (effective-dated)", () => {
  const a: DomainEntitlement = { effective_from: "2025-01-01", annual_hours: 222 };
  const b: DomainEntitlement = { effective_from: "2026-01-01", annual_hours: 259 };
  it("picks the greatest effective_from <= date", () => {
    expect(resolveEntitlement([a, b], "2025-06-01")?.annual_hours).toBe(222);
    expect(resolveEntitlement([a, b], "2026-06-01")?.annual_hours).toBe(259);
    expect(resolveEntitlement([a, b], "2024-06-01")).toBeNull();
  });
});

describe("proratedAnnualHours", () => {
  it("full-timer, full year → the full FTE figure", () => {
    const hours = proratedAnnualHours(ENTITLEMENT, [fullTime], "2020-01-01", null, YEAR_2026);
    expect(hours).toBeCloseTo(259, 6);
  });

  it("part-timer pro-rates by contracted-hours ratio", () => {
    const partTime: DomainSchedule = { ...fullTime, contracted_hours_per_week: 22.2 }; // 0.6 FTE
    const hours = proratedAnnualHours(ENTITLEMENT, [partTime], "2020-01-01", null, YEAR_2026);
    expect(hours).toBeCloseTo(259 * (22.2 / 37), 6); // 155.4
  });

  it("mid-year starter only accrues from their start date", () => {
    // Starts 1 Jul 2026: 184 of 365 days employed (Jul 1 – Dec 31 inclusive).
    const hours = proratedAnnualHours(ENTITLEMENT, [fullTime], "2026-07-01", null, YEAR_2026);
    expect(hours).toBeCloseTo(259 * (184 / 365), 6);
  });

  it("mid-year leaver only accrues up to their end date", () => {
    // Leaves 30 Jun 2026: 181 of 365 days employed (Jan 1 – Jun 30 inclusive).
    const hours = proratedAnnualHours(ENTITLEMENT, [fullTime], "2020-01-01", "2026-06-30", YEAR_2026);
    expect(hours).toBeCloseTo(259 * (181 / 365), 6);
  });

  it("mid-year contracted-hours change is integrated day-by-day", () => {
    // Full-time Jan–Jun, drops to 0.5 FTE (18.5h) from 1 Jul.
    const schedules: DomainSchedule[] = [
      fullTime,
      { ...fullTime, effective_from: "2026-07-01", contracted_hours_per_week: 18.5 },
    ];
    const hours = proratedAnnualHours(ENTITLEMENT, schedules, "2020-01-01", null, YEAR_2026);
    const perDay = 259 / 365;
    // 181 days at ratio 1, 184 days at ratio 0.5.
    const expected = perDay * (181 * 1 + 184 * 0.5);
    expect(hours).toBeCloseTo(expected, 6);
  });
});

describe("remainingLeaveHours", () => {
  it("subtracts the contracted target of each holiday day in the year", () => {
    // Two full weekdays off (Thu 9 Jul, Fri 10 Jul 2026) = 2 × 7.4h = 14.8h used.
    const usage = remainingLeaveHours(259, ["2026-07-09", "2026-07-10"], [fullTime]);
    expect(usage.usedHours).toBeCloseTo(14.8, 6);
    expect(usage.remainingHours).toBeCloseTo(259 - 14.8, 6);
    expect(usage.entitlementHours).toBe(259);
  });

  it("a holiday on a non-working day costs nothing", () => {
    // Sat 11 Jul is not a working day for a Mon–Fri schedule → 0 contracted.
    const usage = remainingLeaveHours(259, ["2026-07-11"], [fullTime]);
    expect(usage.usedHours).toBe(0);
    expect(usage.remainingHours).toBe(259);
  });
});

describe("constant", () => {
  it("full-time baseline matches the DMBC seed (37h)", () => {
    expect(FULL_TIME_HOURS_PER_WEEK).toBe(37);
  });
});
