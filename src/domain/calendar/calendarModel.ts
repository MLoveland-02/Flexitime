// Per-day calendar cells for the employee calendar view (spec §4): each day
// shows hours worked and that day's flexi accrued/lost; rota weekend days and
// the compensating Tuesday are marked; booked flexi days show their status.

import { calendarMonthOf, eachDay, londonWeekday } from "@/lib/time/london";
import {
  contractedMinutesForDay,
  resolveSchedule,
  standardDailyMinutes,
  rotaResolutionForDay,
  type RotaContext,
} from "@/domain/balance/contractedTarget";
import type { DomainSchedule } from "@/domain/balance/types";
import type { RequestStatus, Weekday } from "@/types/models";

export interface CalendarBooking {
  hoursRequested: number;
  status: RequestStatus;
}

export interface CalendarDay {
  dateKey: string;
  weekday: Weekday;
  inEmployment: boolean;
  isHoliday: boolean;
  // Rota effect label for the day ('rota_saturday', 'comp_tuesday', …) or
  // 'standard'. Config-driven, so the set of kinds depends on the org's pattern.
  rotaKind: string;
  workedMinutes: number;
  contractedMinutes: number;
  flexiDeltaMinutes: number; // worked − contracted
  booking: CalendarBooking | null;
}

export interface CalendarInput {
  schedules: DomainSchedule[];
  workedByDay: Map<string, number>;
  holidays: Set<string>;
  bookings: Map<string, CalendarBooking>;
  employmentStart: string;
  employmentEnd: string | null;
  rota?: RotaContext | null;
}

/** Build the cells for the calendar month containing `monthDateKey`. */
export function buildCalendarMonth(
  input: CalendarInput,
  monthDateKey: string,
): CalendarDay[] {
  const { start, end } = calendarMonthOf(monthDateKey);

  return eachDay(start, end).map((dateKey) => {
    const inEmployment =
      daysGte(dateKey, input.employmentStart) &&
      (input.employmentEnd === null || daysGte(input.employmentEnd, dateKey));

    const isHoliday = input.holidays.has(dateKey);
    const schedule = resolveSchedule(input.schedules, dateKey);
    const rotaKind = schedule
      ? (rotaResolutionForDay(input.rota, dateKey, standardDailyMinutes(schedule))?.kind ?? "standard")
      : "standard";

    const contractedMinutes = inEmployment
      ? contractedMinutesForDay(input.schedules, dateKey, isHoliday, input.rota)
      : 0;
    const workedMinutes = inEmployment ? (input.workedByDay.get(dateKey) ?? 0) : 0;

    return {
      dateKey,
      weekday: londonWeekday(dateKey),
      inEmployment,
      isHoliday,
      rotaKind,
      workedMinutes,
      contractedMinutes,
      flexiDeltaMinutes: workedMinutes - contractedMinutes,
      booking: input.bookings.get(dateKey) ?? null,
    };
  });
}

// a >= b for date keys
function daysGte(a: string, b: string): boolean {
  return a >= b; // ISO 'YYYY-MM-DD' sorts lexicographically as chronological
}
