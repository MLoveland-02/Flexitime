// Resolves an employee's contracted target (minutes) for a single day, folding
// in: the effective-dated schedule in force that day, the rota pattern, working
// days, and holiday. Flexi bookings do NOT change this figure — see note in the
// balance engine — they only affect the flags layer.

import { daysBetween, londonWeekday } from "@/lib/time/london";
import { getRotaAdjustment } from "@/domain/rota/rotaPattern";
import type { DomainSchedule } from "./types";

/**
 * The schedule in effect on `dateKey` = the row with the greatest
 * effective_from <= dateKey. Returns null if the employee has no schedule yet
 * on that date (treated as 0 contracted).
 */
export function resolveSchedule(
  schedules: DomainSchedule[],
  dateKey: string,
): DomainSchedule | null {
  let chosen: DomainSchedule | null = null;
  for (const s of schedules) {
    if (daysBetween(s.effective_from, dateKey) < 0) continue; // effective_from is after dateKey
    if (!chosen || daysBetween(chosen.effective_from, s.effective_from) > 0) {
      chosen = s;
    }
  }
  return chosen;
}

/** Standard daily target (minutes) = weekly hours / number of working days. */
export function standardDailyMinutes(schedule: DomainSchedule): number {
  if (schedule.working_days.length === 0) return 0;
  return (schedule.contracted_hours_per_week * 60) / schedule.working_days.length;
}

/**
 * Contracted target minutes for one day.
 * Precedence: holiday (0) → rota override → working-day standard → 0.
 */
export function contractedMinutesForDay(
  schedules: DomainSchedule[],
  dateKey: string,
  isHoliday: boolean,
): number {
  // Holiday is excluded from flexi calc entirely — no target, so no deficit.
  if (isHoliday) return 0;

  const schedule = resolveSchedule(schedules, dateKey);
  if (!schedule) return 0;

  const daily = standardDailyMinutes(schedule);
  const rota = getRotaAdjustment(schedule.rota_anchor_saturday, dateKey, daily);
  if (rota.contractedMinutes !== null) return rota.contractedMinutes;

  // No rota override: a standard working day contributes its daily target;
  // a non-working weekday contributes 0.
  return schedule.working_days.includes(londonWeekday(dateKey)) ? daily : 0;
}
