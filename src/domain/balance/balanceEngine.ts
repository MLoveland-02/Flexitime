// ============================================================================
// Balance engine — the accuracy-critical core.
//
// Model (confirmed decisions):
//   * daily net = worked − contracted (contracted per contractedTarget.ts).
//   * A flexi booking does NOT alter the arithmetic: a booked day off produces
//     the same `worked − contracted` deficit as any absence — that deficit IS
//     the flexi "drawn from the balance". Bookings only affect the flags layer
//     (suppress missed-clock / core-hours flags) — handled elsewhere.
//   * Period = calendar month (Europe/London).
//   * The +10h (600 min) credit cap applies ONLY at the month boundary (the
//     amount CARRIED OVER), not to the balance during the month — an employee
//     can hold +14h on the 24th; only +10h carries into the next month.
//     Deficits carry in FULL (no floor). The uncapped `true` total is retained
//     for the manager reference record.
//   * Leavers freeze: once employment_end_date passes, no day beyond it counts.
// ============================================================================

import { addDays, calendarMonthOf, daysBetween, eachDay } from "@/lib/time/london";
import { contractedMinutesForDay, type RotaContext } from "./contractedTarget";
import {
  CREDIT_CAP_MINUTES,
  type DayFact,
  type DomainSchedule,
  type FlexiBalanceRow,
} from "./types";

export interface EmployeeCalcInput {
  schedules: DomainSchedule[];
  /** Per-day facts keyed by London date key. Missing day = 0 worked, no holiday. */
  days: Map<string, DayFact>;
  employmentStart: string; // 'YYYY-MM-DD'
  employmentEnd: string | null; // inclusive last working day, or null if active
  /** Org rota context (config + the employee's group over time), or null. */
  rota?: RotaContext | null;
}

/** True when a date lies within the employment window (inclusive). */
function withinEmployment(dateKey: string, start: string, end: string | null): boolean {
  if (daysBetween(start, dateKey) < 0) return false; // before start
  if (end && daysBetween(dateKey, end) < 0) return false; // after end (frozen)
  return true;
}

/** Contracted + worked totals for one calendar month (pre-carry). */
export interface MonthTotals {
  period_start: string;
  period_end: string;
  contracted_minutes: number;
  worked_minutes: number;
}

/**
 * Aggregate one calendar month's contracted + worked minutes for an employee.
 * `asOf` (optional) caps day counting: days strictly after it are ignored, so
 * the in-progress current month never counts its future days as a deficit.
 */
export function computeMonth(
  input: EmployeeCalcInput,
  monthStart: string,
  monthEnd: string,
  asOf?: string,
): { contracted: number; worked: number } {
  let contracted = 0;
  let worked = 0;

  for (const dateKey of eachDay(monthStart, monthEnd)) {
    if (!withinEmployment(dateKey, input.employmentStart, input.employmentEnd)) continue;
    if (asOf && daysBetween(dateKey, asOf) < 0) continue; // day is after the cap

    const fact = input.days.get(dateKey);
    const isHoliday = fact?.isHoliday ?? false;
    contracted += contractedMinutesForDay(input.schedules, dateKey, isHoliday, input.rota);
    worked += fact?.workedMinutes ?? 0;
  }

  return { contracted: Math.round(contracted), worked: Math.round(worked) };
}

/**
 * Chain monthly totals into FlexiBalance rows, applying the carry-over rules.
 *
 * The +10h (600 min) credit cap applies ONLY to the amount CARRIED OVER at a
 * month boundary — NOT to the balance during the month. So an employee can be
 * at +14h on the 24th; on the 1st of the next month only +10h carries in.
 * Deficits carry over in full (no floor).
 *
 *   capped_balance_minutes  = the employee's working balance THIS period
 *                             (opening capped carry + this month's net); may
 *                             exceed +600 within a month.
 *   closing_balance_minutes = what carries into next period (credit-capped +600).
 *   true_balance_minutes    = the never-capped running total (manager reference);
 *                             diverges from the working balance only after an
 *                             earlier month's carry-over was clipped.
 * Pure — no dates resolved here, so easily unit-tested.
 */
export function chainPeriods(
  months: MonthTotals[],
  opening: { trueCarry: number; cappedCarry: number } = { trueCarry: 0, cappedCarry: 0 },
): FlexiBalanceRow[] {
  let trueCarry = opening.trueCarry;
  let cappedCarry = opening.cappedCarry;

  return months.map((m) => {
    const net = m.worked_minutes - m.contracted_minutes;
    // Working balance held during/at the end of this month — uncapped here.
    const workingClose = cappedCarry + net;
    const trueClose = trueCarry + net;
    // Only the carry to the next month is credit-capped; deficits carry in full.
    const carryOut = Math.min(workingClose, CREDIT_CAP_MINUTES);

    const row: FlexiBalanceRow = {
      period_start: m.period_start,
      period_end: m.period_end,
      contracted_minutes: m.contracted_minutes,
      worked_minutes: m.worked_minutes,
      true_balance_minutes: trueClose,
      capped_balance_minutes: workingClose,
      carried_over_minutes: cappedCarry,
      closing_balance_minutes: carryOut,
    };

    trueCarry = trueClose;
    cappedCarry = carryOut;
    return row;
  });
}

/**
 * Build ordered monthly FlexiBalance rows across an inclusive range of months.
 * `rangeStart`/`rangeEnd` are any date keys; each calendar month they touch
 * becomes one period. Optional opening carries seed the first period.
 */
export function buildBalances(
  input: EmployeeCalcInput,
  rangeStart: string,
  rangeEnd: string,
  opening: { trueCarry: number; cappedCarry: number } = { trueCarry: 0, cappedCarry: 0 },
): FlexiBalanceRow[] {
  const months: MonthTotals[] = [];
  let cursor = calendarMonthOf(rangeStart).start;
  const lastMonthStart = calendarMonthOf(rangeEnd).start;

  // rangeEnd doubles as the as-of cap so the final (in-progress) month only
  // counts days up to and including rangeEnd.
  while (daysBetween(cursor, lastMonthStart) >= 0) {
    const { start, end } = calendarMonthOf(cursor);
    const { contracted, worked } = computeMonth(input, start, end, rangeEnd);
    months.push({
      period_start: start,
      period_end: end,
      contracted_minutes: contracted,
      worked_minutes: worked,
    });
    cursor = addDays(end, 1); // first day of next month
  }

  return chainPeriods(months, opening);
}
