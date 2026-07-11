// ============================================================================
// Leave entitlement — pure, unit-tested (mirrors balanceEngine.ts style).
//
// annual_hours in leave_entitlement is a FULL-TIME-EQUIVALENT figure. Actual
// entitlement for an employee is pro-rated at read time so it stays correct
// when contracted hours change mid-year:
//
//   * FTE ratio  — the employee's contracted hours ÷ the org's full-time
//                  baseline (37h at DMBC — matches supabase/seed.sql).
//   * employment — the fraction of the leave year they were actually employed.
//
// Both are folded together by accruing, for each employed day of the leave
// year, annual_hours × (contractedThatDay / fullTime) / (days in leave year).
// Summing day-by-day means a mid-year contracted-hours change, a mid-year
// starter and a mid-year leaver all fall out of the same loop.
//
// "Hours taken" for the remaining balance is the sum of the contracted target
// each logged holiday day would otherwise have had (contractedMinutesForDay),
// so remaining stays derived from holiday_entry rather than separately stored.
// ============================================================================

import { addDays, daysBetween, eachDay } from "@/lib/time/london";
import { contractedMinutesForDay, resolveSchedule } from "@/domain/balance/contractedTarget";
import type { DomainSchedule } from "@/domain/balance/types";

/** DMBC full-time baseline (hours/week). Matches the 37h used in the seed. */
export const FULL_TIME_HOURS_PER_WEEK = 37;

/** Effective-dated entitlement row as the domain needs it. */
export interface DomainEntitlement {
  effective_from: string; // 'YYYY-MM-DD'
  annual_hours: number; // full-time-equivalent hours/year
}

/** An inclusive leave-year window. */
export interface LeaveYear {
  start: string; // 'YYYY-MM-DD'
  end: string; // 'YYYY-MM-DD' (inclusive)
}

/** True when a date lies within the employment window (inclusive). */
function withinEmployment(dateKey: string, start: string, end: string | null): boolean {
  if (daysBetween(start, dateKey) < 0) return false;
  if (end && daysBetween(dateKey, end) < 0) return false;
  return true;
}

/**
 * The leave year (start..end inclusive) containing `referenceDate`, given the
 * org's leave-year start month/day. e.g. start 4/1 → 1 Apr..31 Mar.
 */
export function leaveYearFor(
  referenceDate: string,
  startMonth: number,
  startDay: number,
): LeaveYear {
  const [y] = referenceDate.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const startInYear = (year: number) => `${year}-${pad(startMonth)}-${pad(startDay)}`;

  // If the reference date is before this year's start boundary, the leave year
  // began last calendar year.
  const startYear = daysBetween(startInYear(y), referenceDate) >= 0 ? y : y - 1;
  const start = startInYear(startYear);
  // End = day before the next start.
  const nextStart = startInYear(startYear + 1);
  return { start, end: addDays(nextStart, -1) };
}

/**
 * The entitlement in force on `dateKey` = the row with the greatest
 * effective_from <= dateKey, or null if none applies yet.
 */
export function resolveEntitlement(
  entitlements: DomainEntitlement[],
  dateKey: string,
): DomainEntitlement | null {
  let chosen: DomainEntitlement | null = null;
  for (const e of entitlements) {
    if (daysBetween(e.effective_from, dateKey) < 0) continue;
    if (!chosen || daysBetween(chosen.effective_from, e.effective_from) > 0) chosen = e;
  }
  return chosen;
}

/**
 * Pro-rated actual entitlement (hours) for one leave year. Accrues each employed
 * day's share of the FTE annual figure at that day's contracted-hours ratio.
 *
 * @param entitlement the FTE entitlement in force for the leave year.
 * @param schedules   the employee's effective-dated schedules (resolved per day
 *                    so a mid-year contracted-hours change is handled).
 * @param fullTimeHoursPerWeek the org's full-time baseline (default 37).
 */
export function proratedAnnualHours(
  entitlement: DomainEntitlement,
  schedules: DomainSchedule[],
  employmentStart: string,
  employmentEnd: string | null,
  leaveYear: LeaveYear,
  fullTimeHoursPerWeek: number = FULL_TIME_HOURS_PER_WEEK,
): number {
  const allDays = eachDay(leaveYear.start, leaveYear.end);
  const totalDays = allDays.length;
  if (totalDays === 0 || fullTimeHoursPerWeek <= 0) return 0;

  let hours = 0;
  const perDay = entitlement.annual_hours / totalDays;
  for (const day of allDays) {
    if (!withinEmployment(day, employmentStart, employmentEnd)) continue;
    const schedule = resolveSchedule(schedules, day);
    if (!schedule) continue;
    const ratio = schedule.contracted_hours_per_week / fullTimeHoursPerWeek;
    hours += perDay * ratio;
  }
  return hours;
}

/** Result of the remaining-leave calculation (hours). */
export interface LeaveUsage {
  entitlementHours: number;
  usedHours: number;
  remainingHours: number;
}

/**
 * Remaining leave (hours) = pro-rated entitlement − hours implied by the
 * holiday_entry rows falling in the leave year. Each holiday day "costs" the
 * contracted target it would otherwise have had (contractedMinutesForDay with
 * isHoliday=false), so the two calculations stay consistent.
 *
 * @param holidayDatesInYear holiday_entry dates already filtered to the leave year.
 */
export function remainingLeaveHours(
  entitlementHours: number,
  holidayDatesInYear: string[],
  schedules: DomainSchedule[],
): LeaveUsage {
  let usedMinutes = 0;
  for (const date of holidayDatesInYear) {
    usedMinutes += contractedMinutesForDay(schedules, date, false);
  }
  const usedHours = usedMinutes / 60;
  return {
    entitlementHours,
    usedHours,
    remainingHours: entitlementHours - usedHours,
  };
}
