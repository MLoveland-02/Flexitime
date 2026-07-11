// Assembles an employee's leave picture for the current leave year from Supabase
// rows and the pure domain layer (src/domain/leave/entitlement.ts): pro-rated
// FTE entitlement minus the hours implied by this year's holiday_entry rows.
// Returns null when the employee has no entitlement configured yet.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  leaveYearFor,
  resolveEntitlement,
  proratedAnnualHours,
  remainingLeaveHours,
  type DomainEntitlement,
  type LeaveYear,
} from "@/domain/leave/entitlement";
import type { DomainSchedule } from "@/domain/balance/types";
import type { Weekday } from "@/types/models";

export interface LeaveSummary {
  leaveYear: LeaveYear;
  entitlementHours: number;
  usedHours: number;
  remainingHours: number;
}

export async function computeLeaveSummary(
  supabase: SupabaseClient,
  employeeId: string,
  todayKey: string,
): Promise<LeaveSummary | null> {
  const { data: employee } = await supabase
    .from("employee")
    .select("org_id, employment_start_date, employment_end_date")
    .eq("id", employeeId)
    .single();
  if (!employee) return null;

  const { data: org } = await supabase
    .from("organization")
    .select("leave_year_start_month, leave_year_start_day")
    .eq("id", employee.org_id)
    .single();
  if (!org) return null;

  const leaveYear = leaveYearFor(todayKey, org.leave_year_start_month, org.leave_year_start_day);

  const [{ data: entRows }, { data: schedRows }, { data: holRows }] = await Promise.all([
    supabase
      .from("leave_entitlement")
      .select("effective_from, annual_hours")
      .eq("employee_id", employeeId)
      .order("effective_from", { ascending: true }),
    supabase
      .from("employee_schedule")
      .select("effective_from, contracted_hours_per_week, working_days, rota_anchor_saturday")
      .eq("employee_id", employeeId)
      .order("effective_from", { ascending: true }),
    supabase
      .from("holiday_entry")
      .select("date")
      .eq("employee_id", employeeId)
      .gte("date", leaveYear.start)
      .lte("date", leaveYear.end),
  ]);

  const entitlements: DomainEntitlement[] = (entRows ?? []).map((e) => ({
    effective_from: e.effective_from,
    annual_hours: Number(e.annual_hours),
  }));
  // The entitlement currently in force (todayKey falls inside the leave year).
  const current = resolveEntitlement(entitlements, todayKey);
  if (!current) return null;

  const schedules: DomainSchedule[] = (schedRows ?? []).map((s) => ({
    effective_from: s.effective_from,
    contracted_hours_per_week: Number(s.contracted_hours_per_week),
    working_days: s.working_days as Weekday[],
    rota_anchor_saturday: s.rota_anchor_saturday,
  }));

  const prorated = proratedAnnualHours(
    current,
    schedules,
    employee.employment_start_date,
    employee.employment_end_date,
    leaveYear,
  );
  const holidayDates = (holRows ?? []).map((h) => h.date as string);
  const usage = remainingLeaveHours(prorated, holidayDates, schedules);

  return {
    leaveYear,
    entitlementHours: usage.entitlementHours,
    usedHours: usage.usedHours,
    remainingHours: usage.remainingHours,
  };
}
