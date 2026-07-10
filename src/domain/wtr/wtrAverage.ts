// Working Time Regulations 1998 — 48-hour weekly limit as a 17-week ROLLING
// AVERAGE (not a simple weekly total). Flagged on the manager dashboard for
// employees who have not opted out (opt-out handled by the caller). Spec §1/§2.2.

import { addDays, daysBetween, londonDateKey } from "@/lib/time/london";
import { entryWorkedMinutes, type RawTimeEntry } from "@/domain/time/clockState";

export type WtrLevel = "ok" | "approaching" | "exceeding";

export interface WtrResult {
  averageWeeklyHours: number;
  level: WtrLevel;
}

export interface WtrOptions {
  weeks?: number; // default 17
  approachingHours?: number; // default 45
  exceedingHours?: number; // default 48
}

/**
 * Average weekly hours over the trailing `weeks` window ending on referenceKey.
 * Only completed entries contribute (open sessions have no measured duration).
 */
export function wtrAverage(
  entries: RawTimeEntry[],
  referenceKey: string,
  opts: WtrOptions = {},
): WtrResult {
  const weeks = opts.weeks ?? 17;
  const approaching = opts.approachingHours ?? 45;
  const exceeding = opts.exceedingHours ?? 48;

  const windowStart = addDays(referenceKey, -(weeks * 7 - 1));

  let totalMinutes = 0;
  for (const e of entries) {
    const day = londonDateKey(new Date(e.clock_in_at));
    if (daysBetween(windowStart, day) < 0) continue; // before window
    if (daysBetween(day, referenceKey) < 0) continue; // after window
    totalMinutes += entryWorkedMinutes(e);
  }

  const averageWeeklyHours = totalMinutes / 60 / weeks;
  const level: WtrLevel =
    averageWeeklyHours >= exceeding
      ? "exceeding"
      : averageWeeklyHours >= approaching
        ? "approaching"
        : "ok";

  return { averageWeeklyHours, level };
}
