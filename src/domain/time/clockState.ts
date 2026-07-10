// Pure helpers over an employee's time entries: open-session detection (drives
// the single toggling clock button) and worked-minute bucketing by London day
// (feeds the balance engine). No night-shift work on this team, so an entry is
// attributed wholly to the London day of its clock-in (spec §1/§6).

import { londonDateKey } from "@/lib/time/london";

export interface RawTimeEntry {
  clock_in_at: string; // ISO UTC
  clock_out_at: string | null; // ISO UTC, null = open session
  break_minutes: number;
}

/** An entry with no clock-out is an open session. */
export function openSession<T extends RawTimeEntry>(entries: T[]): T | null {
  return entries.find((e) => e.clock_out_at === null) ?? null;
}

export function hasOpenSession(entries: RawTimeEntry[]): boolean {
  return openSession(entries) !== null;
}

/** Net worked minutes for a completed entry (duration minus manual break). */
export function entryWorkedMinutes(entry: RawTimeEntry): number {
  if (entry.clock_out_at === null) return 0;
  const ms =
    new Date(entry.clock_out_at).getTime() - new Date(entry.clock_in_at).getTime();
  return Math.max(0, ms / 60_000 - entry.break_minutes);
}

/** Sum worked minutes per London day key across all completed entries. */
export function workedMinutesByDay(entries: RawTimeEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.clock_out_at === null) continue;
    const key = londonDateKey(new Date(e.clock_in_at));
    out.set(key, (out.get(key) ?? 0) + entryWorkedMinutes(e));
  }
  return out;
}
