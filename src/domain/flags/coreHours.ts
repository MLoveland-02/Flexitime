// Core-hours breach detection for the manager dashboard (spec §1).
//
// A breach = on a day the employee is expected in, their clock coverage does
// not span the configured core window (e.g. present 10:00–16:00). Informational
// only — never blocks clocking. Same exclusions as the missed-clock check:
// skip holiday / rota Tuesday off / non-working days / approved full-day flexi.
//
// To avoid double-flagging with the missed-clock banner, a day with NO entries
// at all is treated as a missed clock-in (handled elsewhere), not a core-hours
// breach. We flag only days that HAVE entries but fail to cover the window.
//
// Coverage model: earliest clock-in <= core start AND latest clock-out >= core
// end (span coverage; a mid-window break is not treated as a breach).

import { addDays, daysBetween, londonDateKey, londonMinutesOfDay } from "@/lib/time/london";
import { contractedMinutesForDay, type RotaContext } from "@/domain/balance/contractedTarget";
import type { DomainSchedule } from "@/domain/balance/types";
import type { RawTimeEntry } from "@/domain/time/clockState";

export interface CoreHoursParams {
  rangeStart: string;
  rangeEnd: string;
  entries: RawTimeEntry[];
  schedules: DomainSchedule[];
  holidays: Set<string>;
  fullDayFlexi: Set<string>;
  coreStartMinutes: number | null; // minutes past midnight, or null if unset
  coreEndMinutes: number | null;
  employmentStart: string;
  employmentEnd: string | null;
  rota?: RotaContext | null;
}

export function coreHoursBreachDays(params: CoreHoursParams): string[] {
  if (params.coreStartMinutes === null || params.coreEndMinutes === null) return [];

  // Group entries by their clock-in London day, tracking earliest in / latest out.
  const byDay = new Map<string, { earliestIn: number; latestOut: number | null }>();
  for (const e of params.entries) {
    const day = londonDateKey(new Date(e.clock_in_at));
    const inMin = londonMinutesOfDay(new Date(e.clock_in_at));
    const outMin = e.clock_out_at ? londonMinutesOfDay(new Date(e.clock_out_at)) : null;
    const cur = byDay.get(day);
    if (!cur) {
      byDay.set(day, { earliestIn: inMin, latestOut: outMin });
    } else {
      cur.earliestIn = Math.min(cur.earliestIn, inMin);
      cur.latestOut =
        outMin === null ? cur.latestOut : Math.max(cur.latestOut ?? 0, outMin);
    }
  }

  const breaches: string[] = [];
  for (let d = params.rangeStart; daysBetween(d, params.rangeEnd) >= 0; d = addDays(d, 1)) {
    if (daysBetween(params.employmentStart, d) < 0) continue;
    if (params.employmentEnd && daysBetween(d, params.employmentEnd) < 0) continue;
    if (params.fullDayFlexi.has(d)) continue;
    if (contractedMinutesForDay(params.schedules, d, params.holidays.has(d), params.rota) <= 0) continue;

    const cov = byDay.get(d);
    if (!cov) continue; // no entries → missed clock-in, not a core-hours breach

    const covered =
      cov.earliestIn <= params.coreStartMinutes &&
      cov.latestOut !== null &&
      cov.latestOut >= params.coreEndMinutes;
    if (!covered) breaches.push(d);
  }

  return breaches;
}
