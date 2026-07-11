// Resolves an employee's contracted target (minutes) for a single day, folding
// in: the effective-dated schedule in force that day, the rota pattern, working
// days, and holiday. Flexi bookings do NOT change this figure — see note in the
// balance engine — they only affect the flags layer.
//
// Rota is now CONFIG-DRIVEN (spec §7 cutover): callers pass an optional
// RotaContext (the org's active pattern + the employee's effective-dated group
// membership) and this resolves it through the pattern-agnostic engine
// (resolveRota). No RotaContext (a new org with no pattern, or an unenrolled
// employee) means "standard, no rota" — the legacy rota_anchor_saturday field is
// no longer consulted here.

import { daysBetween, londonWeekday } from "@/lib/time/london";
import { resolveRota, type RotaPatternConfig, type RotaResolution } from "@/domain/rota/rotaEngine";
import type { DomainSchedule } from "./types";

/** An employee's effective-dated group membership (mirrors rota_group_member). */
export interface DomainRotaMembership {
  effective_from: string; // 'YYYY-MM-DD'
  group_id: string;
}

/** Everything the rota engine needs for one employee: the org's pattern + their group over time. */
export interface RotaContext {
  config: RotaPatternConfig;
  memberships: DomainRotaMembership[];
}

/**
 * The employee's rota group on `dateKey` = the membership row with the greatest
 * effective_from <= dateKey (forward-only, like resolveSchedule), or null when
 * they are not yet enrolled.
 */
export function resolveRotaGroup(
  memberships: DomainRotaMembership[],
  dateKey: string,
): string | null {
  let chosen: DomainRotaMembership | null = null;
  for (const m of memberships) {
    if (daysBetween(m.effective_from, dateKey) < 0) continue;
    if (!chosen || daysBetween(chosen.effective_from, m.effective_from) > 0) chosen = m;
  }
  return chosen?.group_id ?? null;
}

/**
 * Resolve the rota's contribution for one day via the config engine, or null
 * when there is no rota context (org has no pattern) — i.e. standard weekday
 * logic applies.
 */
export function rotaResolutionForDay(
  rota: RotaContext | null | undefined,
  dateKey: string,
  standardDaily: number,
): RotaResolution | null {
  if (!rota) return null;
  const groupId = resolveRotaGroup(rota.memberships, dateKey);
  return resolveRota(rota.config, groupId, dateKey, standardDaily);
}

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
 *
 * @param rota optional org rota context; omitted/null means "no rota".
 */
export function contractedMinutesForDay(
  schedules: DomainSchedule[],
  dateKey: string,
  isHoliday: boolean,
  rota?: RotaContext | null,
): number {
  // Holiday is excluded from flexi calc entirely — no target, so no deficit.
  if (isHoliday) return 0;

  const schedule = resolveSchedule(schedules, dateKey);
  if (!schedule) return 0;

  const daily = standardDailyMinutes(schedule);
  const res = rotaResolutionForDay(rota, dateKey, daily);
  if (res && res.contractedMinutes !== null) return res.contractedMinutes;

  // No rota override: a standard working day contributes its daily target;
  // a non-working weekday contributes 0.
  return schedule.working_days.includes(londonWeekday(dateKey)) ? daily : 0;
}
