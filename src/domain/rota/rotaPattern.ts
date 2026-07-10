// ============================================================================
// Rota module — ISOLATED and SWAPPABLE (spec §7).
//
// This team's specific pattern: a 5-week (35-day) cycle in which one weekend is
// worked as half-days (Sat + Sun), compensated by the following Tuesday off.
// ⚠️ This pattern is specific to ONE team. It is NOT a universal default. To
// support a different team, swap or remove THIS file — no rota constants leak
// into the balance engine, which only calls getRotaAdjustment(...).
//
// A rota-enrolled employee has a rota_anchor_saturday (one known "rota
// Saturday"). Every other rota weekend and its compensating Tuesday repeat
// every 35 days from the anchor, forwards and backwards, computed on the fly.
//
// Half-day = half the employee's standard daily target (7.4h → 3.7h for a
// full-timer). The compensating Tuesday's target is 0.
// ============================================================================

import { daysBetween, londonWeekday } from "@/lib/time/london";

const ROTA_CYCLE_DAYS = 35; // 5 weeks
const SUNDAY_OFFSET = 1; // rota Saturday + 1
const COMP_TUESDAY_OFFSET = 3; // rota Saturday + 3 (Sat→Tue)

export type RotaKind = "rota_saturday" | "rota_sunday" | "comp_tuesday" | "standard";

export interface RotaAdjustment {
  kind: RotaKind;
  /**
   * Contracted target (minutes) this date's rota status imposes, or null when
   * the rota imposes nothing and the standard weekday logic should apply.
   */
  contractedMinutes: number | null;
}

const STANDARD: RotaAdjustment = { kind: "standard", contractedMinutes: null };

/** True when `date` is exactly N×35 days from `anchorPlusOffset` (both ways). */
function onCycle(anchorSaturday: string, offset: number, dateKey: string): boolean {
  const delta = daysBetween(anchorSaturday, dateKey) - offset;
  return delta % ROTA_CYCLE_DAYS === 0;
}

/**
 * Rota contribution for a given date.
 *
 * @param rotaAnchorSaturday one known rota Saturday ('YYYY-MM-DD'), or null if
 *        the employee is not on the rota.
 * @param dateKey the London calendar date to evaluate.
 * @param standardDailyMinutes the employee's standard daily target, used to
 *        derive the half-day value (half of it).
 */
export function getRotaAdjustment(
  rotaAnchorSaturday: string | null,
  dateKey: string,
  standardDailyMinutes: number,
): RotaAdjustment {
  if (!rotaAnchorSaturday) return STANDARD;

  const weekday = londonWeekday(dateKey);
  const halfDay = standardDailyMinutes / 2;

  if (weekday === "sat" && onCycle(rotaAnchorSaturday, 0, dateKey)) {
    return { kind: "rota_saturday", contractedMinutes: halfDay };
  }
  if (weekday === "sun" && onCycle(rotaAnchorSaturday, SUNDAY_OFFSET, dateKey)) {
    return { kind: "rota_sunday", contractedMinutes: halfDay };
  }
  if (weekday === "tue" && onCycle(rotaAnchorSaturday, COMP_TUESDAY_OFFSET, dateKey)) {
    return { kind: "comp_tuesday", contractedMinutes: 0 };
  }
  return STANDARD;
}
