// Missed clock-in/out detection for the employee warning banner (spec §1).
//
// Two cases:
//   1. An open session from a PREVIOUS day (clocked in, never clocked out).
//   2. A completed past working day with NO clock-in at all.
//
// Both MUST exclude days where the contracted target is already 0 for a known
// reason — holiday, the rota Tuesday off, non-working days — and approved
// full-day flexi bookings. `contractedMinutesForDay` already returns 0 for
// holiday / comp-Tuesday / non-working days, so a single ">0" check covers
// them; full-day flexi is passed in explicitly.

import { addDays, daysBetween, londonDateKey } from "@/lib/time/london";
import { contractedMinutesForDay, type RotaContext } from "@/domain/balance/contractedTarget";
import type { DomainSchedule } from "@/domain/balance/types";
import type { RawTimeEntry } from "@/domain/time/clockState";

export interface MissedClockParams {
  todayKey: string;
  entries: RawTimeEntry[];
  schedules: DomainSchedule[];
  holidays: Set<string>;
  /** Dates fully covered by an approved flexi booking (no clock-in expected). */
  fullDayFlexi: Set<string>;
  employmentStart: string;
  employmentEnd: string | null;
  rota?: RotaContext | null;
  lookbackDays?: number; // default 28 (the self-service backdating window)
}

export interface MissedClockResult {
  openFromPriorDay: boolean;
  missingDays: string[];
}

export function detectMissedClock(params: MissedClockParams): MissedClockResult {
  const lookback = params.lookbackDays ?? 28;

  // Case 1: any open session whose clock-in day is before today.
  const openFromPriorDay = params.entries.some(
    (e) =>
      e.clock_out_at === null &&
      daysBetween(londonDateKey(new Date(e.clock_in_at)), params.todayKey) > 0,
  );

  // Days that have at least one clock-in.
  const daysWithEntry = new Set(
    params.entries.map((e) => londonDateKey(new Date(e.clock_in_at))),
  );

  const missingDays: string[] = [];
  const windowStart = addDays(params.todayKey, -lookback);

  for (let d = windowStart; daysBetween(d, params.todayKey) > 0; d = addDays(d, 1)) {
    // Only past days (strictly before today) are candidates.
    if (daysBetween(params.employmentStart, d) < 0) continue; // before employment
    if (params.employmentEnd && daysBetween(d, params.employmentEnd) < 0) continue; // after leaving
    if (params.fullDayFlexi.has(d)) continue; // authorised full-day flexi

    const contracted = contractedMinutesForDay(params.schedules, d, params.holidays.has(d), params.rota);
    if (contracted <= 0) continue; // holiday / comp-Tuesday / non-working day

    if (!daysWithEntry.has(d)) missingDays.push(d);
  }

  return { openFromPriorDay, missingDays };
}
