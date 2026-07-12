import { describe, it, expect } from "vitest";
import {
  buildBalances,
  chainPeriods,
  computeMonth,
  type EmployeeCalcInput,
  type MonthTotals,
} from "@/domain/balance/balanceEngine";
import { currentBalance } from "@/domain/balance/currentBalance";
import type { DayFact, DomainSchedule } from "@/domain/balance/types";
import { rotaFor } from "./_fixtures/rota";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
};

function daysFrom(entries: Record<string, Partial<DayFact>>): Map<string, DayFact> {
  const m = new Map<string, DayFact>();
  for (const [k, v] of Object.entries(entries)) {
    m.set(k, { workedMinutes: v.workedMinutes ?? 0, isHoliday: v.isHoliday ?? false });
  }
  return m;
}

describe("chainPeriods — carry-over cap & true/capped divergence", () => {
  const period = (i: number, contracted: number, worked: number): MonthTotals => ({
    period_start: `2026-0${i}-01`,
    period_end: `2026-0${i}-28`,
    contracted_minutes: contracted,
    worked_minutes: worked,
  });

  it("carries a sub-cap credit forward untouched", () => {
    const [row] = chainPeriods([period(1, 2220, 2520)]); // net +300
    expect(row.true_balance_minutes).toBe(300);
    expect(row.capped_balance_minutes).toBe(300);
    expect(row.carried_over_minutes).toBe(0);
  });

  it("shows the full +900 balance in-month but only carries +600 over", () => {
    const [row] = chainPeriods([period(1, 2220, 3120)]); // net +900 (15h)
    expect(row.true_balance_minutes).toBe(900);
    expect(row.capped_balance_minutes).toBe(900); // working balance is uncapped within the month
    expect(row.closing_balance_minutes).toBe(600); // only +10h carries into next month
  });

  it("applies NO floor to a deficit (carries in full)", () => {
    const [row] = chainPeriods([period(1, 2220, 1320)]); // net -900
    expect(row.true_balance_minutes).toBe(-900);
    expect(row.capped_balance_minutes).toBe(-900); // no deficit cap
  });

  it("opens next month from the capped carry, then accrues on top", () => {
    const rows = chainPeriods([
      period(1, 2220, 3120), // +900 → working 900, carries +600 into month 2
      period(2, 2220, 2420), // +200 → working 600+200=800, true 900+200=1100
    ]);
    expect(rows[1].carried_over_minutes).toBe(600); // only +10h carried in
    expect(rows[1].true_balance_minutes).toBe(1100); // never-capped reference
    expect(rows[1].capped_balance_minutes).toBe(800); // working balance this month
    expect(rows[1].closing_balance_minutes).toBe(600); // caps again for month 3
  });
});

describe("computeMonth — part weeks, leavers, holiday, rota", () => {
  it("counts only working days within the employment window (leaver freeze)", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: daysFrom({
        "2026-07-06": { workedMinutes: 480 },
        "2026-07-07": { workedMinutes: 480 },
        "2026-07-08": { workedMinutes: 480 },
        "2026-07-09": { workedMinutes: 480 },
        "2026-07-10": { workedMinutes: 480 },
        // Worked after the leaving date must be ignored (frozen):
        "2026-07-13": { workedMinutes: 480 },
      }),
      employmentStart: "2026-07-06",
      employmentEnd: "2026-07-10", // last working day Fri
    };
    const { contracted, worked } = computeMonth(input, "2026-07-01", "2026-07-31");
    expect(contracted).toBe(5 * 444); // only Mon–Fri of that one week
    expect(worked).toBe(5 * 480); // the post-leave day is excluded
  });

  it("counts only days from the start date for a new starter (part week)", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: new Map(),
      employmentStart: "2026-07-29", // Wed
      employmentEnd: null,
    };
    // Wed/Thu/Fri 29–31 July only
    expect(computeMonth(input, "2026-07-01", "2026-07-31").contracted).toBe(3 * 444);
  });

  it("excludes holidays from contracted time", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: daysFrom({ "2026-07-08": { isHoliday: true } }),
      employmentStart: "2026-07-06",
      employmentEnd: "2026-07-10",
    };
    expect(computeMonth(input, "2026-07-01", "2026-07-31").contracted).toBe(4 * 444);
  });

  it("applies the rota inside the engine (neutral fortnight)", () => {
    // Rota comes from the threaded RotaContext now (group A, anchored 2026-07-11),
    // not a schedule field. The fortnight still nets to a neutral 74h: the worked
    // rota weekend (Sat+Sun @ 3.7h) exactly offsets the compensating Tuesday off.
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      rota: rotaFor("A"),
      days: new Map(),
      employmentStart: "2026-07-06",
      employmentEnd: "2026-07-17",
    };
    expect(computeMonth(input, "2026-07-01", "2026-07-31").contracted).toBe(74 * 60);
  });
});

describe("currentBalance — as-of end of yesterday", () => {
  it("does not count today or future days of the in-progress month", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: daysFrom({
        "2026-07-06": { workedMinutes: 444 },
        "2026-07-07": { workedMinutes: 444 },
        "2026-07-08": { workedMinutes: 444 },
      }),
      employmentStart: "2026-07-06",
      employmentEnd: null,
    };
    // Today = Fri 10 Jul → as-of = Thu 9 Jul. Counts Mon–Thu contracted (4×444)
    // vs worked Mon–Wed (3×444); Thu worked 0. Today (Fri) is excluded.
    const bal = currentBalance(input, "2026-07-10");
    expect(bal.asOf).toBe("2026-07-09");
    expect(bal.cappedMinutes).toBe(3 * 444 - 4 * 444); // −444
  });

  it("is zero for an employee who started today", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: new Map(),
      employmentStart: "2026-07-10",
      employmentEnd: null,
    };
    expect(currentBalance(input, "2026-07-10").cappedMinutes).toBe(0);
  });
});

describe("buildBalances — end to end across two months", () => {
  it("produces one row per calendar month with chained carry", () => {
    const input: EmployeeCalcInput = {
      schedules: [fullTime],
      days: daysFrom({
        "2026-07-06": { workedMinutes: 444 },
        "2026-07-07": { workedMinutes: 444 },
        "2026-07-08": { workedMinutes: 444 },
        "2026-07-09": { workedMinutes: 444 },
        "2026-07-10": { workedMinutes: 984 }, // +540 over on the Friday
      }),
      employmentStart: "2026-07-06",
      employmentEnd: "2026-07-10",
    };
    const rows = buildBalances(input, "2026-07-01", "2026-08-31");
    expect(rows).toHaveLength(2);
    expect(rows[0].period_start).toBe("2026-07-01");
    expect(rows[0].true_balance_minutes).toBe(540);
    // August: frozen leaver → no contracted, no worked, balance unchanged
    expect(rows[1].contracted_minutes).toBe(0);
    expect(rows[1].carried_over_minutes).toBe(540);
    expect(rows[1].true_balance_minutes).toBe(540);
  });
});
