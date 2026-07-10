// ============================================================================
// Rota engine — CONFIG-DRIVEN and pattern-agnostic (spec §7 generalisation).
//
// Unlike rotaPattern.ts (which hardcodes the DMBC 5-week weekend rota), this
// engine knows NO pattern specifics. It takes a RotaPatternConfig — a cycle
// length/unit, an anchor date, position→group slots, and day-offset effects —
// and answers two questions purely from date arithmetic:
//
//   * whose turn is it?   (cyclePosition / activeGroupId)
//   * what does an employee's day look like under the pattern?  (resolveRota)
//
// A different org's pattern is a different row set, not different code. All
// calendar math is Europe/London (via lib/time/london), matching the rest of
// the domain layer.
// ============================================================================

import { daysBetween } from "@/lib/time/london";

export type RotaCycleUnit = "week" | "day";

/** A position-in-cycle → group assignment (one row of rota_pattern_slot). */
export interface RotaSlot {
  position: number; // 0-based, 0 <= position < cycleLength
  groupId: string;
}

/**
 * What "being the on-duty group this period" does to a day, keyed by the day's
 * offset within the active period. contractedMinutes override =
 * fractionOfStandard × standardDailyMinutes (one row of rota_slot_effect).
 */
export interface RotaEffect {
  dayOffset: number; // 0-based offset within the active period
  kind: string; // stable label, e.g. 'rota_saturday'
  fractionOfStandard: number;
}

export interface RotaPatternConfig {
  cycleLength: number;
  cycleUnit: RotaCycleUnit;
  cycleAnchorDate: string; // 'YYYY-MM-DD' — first day of cycle position 0
  slots: RotaSlot[];
  effects: RotaEffect[];
}

export interface RotaResolution {
  /** effect kind when the pattern imposes one this day, else 'standard'. */
  kind: string;
  /**
   * Contracted target (minutes) the pattern imposes this day, or null when it
   * imposes nothing and the standard weekday logic should apply. Mirrors the
   * RotaAdjustment.contractedMinutes contract in rotaPattern.ts.
   */
  contractedMinutes: number | null;
  /** True when the employee's own group is the on-duty group this period. */
  isEmployeeActive: boolean;
}

const STANDARD: RotaResolution = {
  kind: "standard",
  contractedMinutes: null,
  isEmployeeActive: false,
};

/** Days in one cycle period for a given unit. */
function periodDays(unit: RotaCycleUnit): number {
  return unit === "week" ? 7 : 1;
}

/** Floor division (toward −∞), so pre-anchor dates wrap correctly. */
function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/**
 * Where `dateKey` falls in the cycle, purely from the anchor. Works forwards
 * and backwards from the anchor.
 *
 * @returns position 0..cycleLength-1 and the day's offset within its period.
 */
export function cyclePosition(
  cfg: RotaPatternConfig,
  dateKey: string,
): { position: number; dayOffsetInPeriod: number } {
  const step = periodDays(cfg.cycleUnit);
  const totalDays = daysBetween(cfg.cycleAnchorDate, dateKey);
  const periodsFromAnchor = floorDiv(totalDays, step);
  const dayOffsetInPeriod = totalDays - periodsFromAnchor * step;
  const position =
    ((periodsFromAnchor % cfg.cycleLength) + cfg.cycleLength) % cfg.cycleLength;
  return { position, dayOffsetInPeriod };
}

/** The group scheduled ("whose turn") for the period containing `dateKey`. */
export function activeGroupId(cfg: RotaPatternConfig, dateKey: string): string | null {
  const { position } = cyclePosition(cfg, dateKey);
  return cfg.slots.find((s) => s.position === position)?.groupId ?? null;
}

/**
 * The pattern's contribution for one employee on one day.
 *
 * @param employeeGroupId the employee's group on this date, or null if the
 *        employee is not enrolled in the pattern.
 * @param standardDailyMinutes the employee's standard daily target; effect
 *        overrides are derived as a fraction of it (so part-timers scale).
 */
export function resolveRota(
  cfg: RotaPatternConfig,
  employeeGroupId: string | null,
  dateKey: string,
  standardDailyMinutes: number,
): RotaResolution {
  if (!employeeGroupId) return STANDARD;

  const { position, dayOffsetInPeriod } = cyclePosition(cfg, dateKey);
  const scheduled = cfg.slots.find((s) => s.position === position)?.groupId ?? null;
  if (scheduled !== employeeGroupId) return STANDARD;

  const effect = cfg.effects.find((e) => e.dayOffset === dayOffsetInPeriod);
  if (!effect) return { kind: "standard", contractedMinutes: null, isEmployeeActive: true };

  return {
    kind: effect.kind,
    contractedMinutes: standardDailyMinutes * effect.fractionOfStandard,
    isEmployeeActive: true,
  };
}

// ---------------------------------------------------------------------------
// DB row → config mapper. Pure; keeps the engine decoupled from Supabase. The
// live consumer cutover (contractedTarget.ts) is a later pass — this exists so
// a loader can assemble a config without the engine importing any client.
// ---------------------------------------------------------------------------
export interface RotaPatternRow {
  cycle_length: number;
  cycle_unit: RotaCycleUnit;
  cycle_anchor_date: string;
}

export function buildRotaPatternConfig(
  pattern: RotaPatternRow,
  slots: { position: number; group_id: string }[],
  effects: { day_offset: number; kind: string; fraction_of_standard: number }[],
): RotaPatternConfig {
  return {
    cycleLength: pattern.cycle_length,
    cycleUnit: pattern.cycle_unit,
    cycleAnchorDate: pattern.cycle_anchor_date,
    slots: slots.map((s) => ({ position: s.position, groupId: s.group_id })),
    effects: effects.map((e) => ({
      dayOffset: e.day_offset,
      kind: e.kind,
      fractionOfStandard: Number(e.fraction_of_standard),
    })),
  };
}
