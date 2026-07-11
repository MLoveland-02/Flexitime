// Computes a manager's-eye summary for one team member, reusing the domain
// layer: live balance (capped + true), currently clocked in, WTR level,
// core-hours breaches and missed clock-ins over a trailing window.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, londonDateKey, timeStringToMinutes } from "@/lib/time/london";
import { currentBalance } from "@/domain/balance/currentBalance";
import { hasOpenSession } from "@/domain/time/clockState";
import { detectMissedClock } from "@/domain/flags/missedClock";
import { coreHoursBreachDays } from "@/domain/flags/coreHours";
import { wtrAverage, type WtrLevel } from "@/domain/wtr/wtrAverage";
import { loadEmployeeContext } from "./employeeContext";
import type { Employee } from "@/types/models";

export interface MemberSummary {
  employee: Employee;
  clockedIn: boolean;
  cappedMinutes: number;
  trueMinutes: number;
  wtrOptedOut: boolean;
  wtrAverageHours: number;
  wtrLevel: WtrLevel;
  coreBreachDays: string[];
  missedDays: string[];
  openFromPriorDay: boolean;
}

const TRAILING_DAYS = 28;

export async function computeMemberSummary(
  supabase: SupabaseClient,
  employeeId: string,
  todayKey: string,
): Promise<MemberSummary | null> {
  const ctx = await loadEmployeeContext(supabase, employeeId);
  if (!ctx) return null;

  const yesterday = addDays(todayKey, -1);
  const balance = currentBalance(ctx.calcInput, todayKey);

  const missed = detectMissedClock({
    todayKey,
    entries: ctx.entries,
    schedules: ctx.schedules,
    holidays: ctx.holidays,
    fullDayFlexi: ctx.fullDayFlexi,
    employmentStart: ctx.calcInput.employmentStart,
    employmentEnd: ctx.calcInput.employmentEnd,
    rota: ctx.rota,
  });

  const coreBreachDays = coreHoursBreachDays({
    rangeStart: addDays(yesterday, -(TRAILING_DAYS - 1)),
    rangeEnd: yesterday,
    entries: ctx.entries,
    schedules: ctx.schedules,
    holidays: ctx.holidays,
    fullDayFlexi: ctx.fullDayFlexi,
    coreStartMinutes: ctx.employee.core_hours_start
      ? timeStringToMinutes(ctx.employee.core_hours_start)
      : null,
    coreEndMinutes: ctx.employee.core_hours_end
      ? timeStringToMinutes(ctx.employee.core_hours_end)
      : null,
    employmentStart: ctx.calcInput.employmentStart,
    employmentEnd: ctx.calcInput.employmentEnd,
    rota: ctx.rota,
  });

  const wtr = wtrAverage(ctx.entries, todayKey);

  return {
    employee: ctx.employee,
    clockedIn: hasOpenSession(ctx.entries),
    cappedMinutes: balance.cappedMinutes,
    trueMinutes: balance.trueMinutes,
    wtrOptedOut: ctx.employee.wtr_opted_out,
    wtrAverageHours: wtr.averageWeeklyHours,
    wtrLevel: wtr.level,
    coreBreachDays,
    missedDays: missed.missingDays,
    openFromPriorDay: missed.openFromPriorDay,
  };
}
