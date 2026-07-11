// Loads and assembles everything the domain layer needs to compute an
// employee's balance, flags and calendar from Supabase rows. Used by the
// employee dashboard/calendar and (Phase 4b) the manager team view.

import type { SupabaseClient } from "@supabase/supabase-js";
import { contractedMinutesForDay, type RotaContext } from "@/domain/balance/contractedTarget";
import type { DayFact, DomainSchedule } from "@/domain/balance/types";
import type { EmployeeCalcInput } from "@/domain/balance/balanceEngine";
import { workedMinutesByDay, type RawTimeEntry } from "@/domain/time/clockState";
import type { CalendarBooking } from "@/domain/calendar/calendarModel";
import { loadRotaContext } from "./rotaContext";
import type { Employee, RequestStatus, Weekday } from "@/types/models";

export interface EmployeeContext {
  employee: Employee;
  schedules: DomainSchedule[];
  entries: RawTimeEntry[];
  workedByDay: Map<string, number>;
  holidays: Set<string>;
  /** All bookings keyed by date (for the calendar view). */
  bookings: Map<string, CalendarBooking>;
  /** Dates fully covered by an APPROVED flexi booking (no clock-in expected). */
  fullDayFlexi: Set<string>;
  /** The org's rota config + this employee's group over time, or null. */
  rota: RotaContext | null;
  calcInput: EmployeeCalcInput;
}

export async function loadEmployeeContext(
  supabase: SupabaseClient,
  employeeId: string,
): Promise<EmployeeContext | null> {
  const { data: employee } = await supabase
    .from("employee")
    .select("*")
    .eq("id", employeeId)
    .single();
  if (!employee) return null;

  const [{ data: scheduleRows }, { data: entryRows }, { data: holidayRows }, { data: bookingRows }, rota] =
    await Promise.all([
      supabase
        .from("employee_schedule")
        .select("effective_from, contracted_hours_per_week, working_days, rota_anchor_saturday")
        .eq("employee_id", employeeId)
        .order("effective_from", { ascending: true }),
      supabase
        .from("time_entry")
        .select("clock_in_at, clock_out_at, break_minutes")
        .eq("employee_id", employeeId)
        .order("clock_in_at", { ascending: true }),
      supabase.from("holiday_entry").select("date").eq("employee_id", employeeId),
      supabase
        .from("flexi_booking")
        .select("date, hours_requested, status")
        .eq("employee_id", employeeId),
      loadRotaContext(supabase, employeeId),
    ]);

  const schedules: DomainSchedule[] = (scheduleRows ?? []).map((s) => ({
    effective_from: s.effective_from,
    contracted_hours_per_week: Number(s.contracted_hours_per_week),
    working_days: s.working_days as Weekday[],
    rota_anchor_saturday: s.rota_anchor_saturday,
  }));

  const entries = (entryRows ?? []) as RawTimeEntry[];
  const workedByDay = workedMinutesByDay(entries);
  const holidays = new Set<string>((holidayRows ?? []).map((h) => h.date));

  const bookings = new Map<string, CalendarBooking>();
  const fullDayFlexi = new Set<string>();
  for (const b of bookingRows ?? []) {
    const hours = Number(b.hours_requested);
    bookings.set(b.date, { hoursRequested: hours, status: b.status as RequestStatus });
    if (b.status === "approved") {
      // Full-day = the booking covers the whole standard contracted target.
      const dayContracted = contractedMinutesForDay(schedules, b.date, false, rota);
      if (hours * 60 >= dayContracted && dayContracted > 0) fullDayFlexi.add(b.date);
    }
  }

  // Day facts for the balance engine: worked minutes + holiday flags.
  const days = new Map<string, DayFact>();
  for (const [dateKey, worked] of workedByDay) {
    days.set(dateKey, { workedMinutes: worked, isHoliday: holidays.has(dateKey) });
  }
  for (const dateKey of holidays) {
    if (!days.has(dateKey)) days.set(dateKey, { workedMinutes: 0, isHoliday: true });
  }

  const calcInput: EmployeeCalcInput = {
    schedules,
    days,
    employmentStart: employee.employment_start_date,
    employmentEnd: employee.employment_end_date,
    rota,
  };

  return {
    employee: employee as Employee,
    schedules,
    entries,
    workedByDay,
    holidays,
    bookings,
    fullDayFlexi,
    rota,
    calcInput,
  };
}
