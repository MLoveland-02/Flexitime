// Section 3.6 — proves the LIVE cutover is behaviour-preserving: for the
// original org's real rota (an employee anchored on 2026-07-11 ≡ group A of the
// seeded 5-week pattern), the new config-driven contractedMinutesForDay must
// produce byte-for-byte the same daily contracted target as the legacy path
// (getRotaAdjustment + weekday rule) it replaces — every day, weekdays included.

import { describe, it, expect } from "vitest";
import {
  contractedMinutesForDay,
  standardDailyMinutes,
} from "@/domain/balance/contractedTarget";
import { getRotaAdjustment } from "@/domain/rota/rotaPattern";
import { eachDay, londonWeekday } from "@/lib/time/london";
import type { DomainSchedule } from "@/domain/balance/types";
import { rotaFor, DMBC_ANCHOR } from "./_fixtures/rota";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
  rota_anchor_saturday: null,
};

/** The pre-cutover contractedMinutesForDay, reconstructed from rotaPattern.ts. */
function legacyContracted(schedule: DomainSchedule, anchor: string | null, dateKey: string): number {
  const daily = standardDailyMinutes(schedule);
  const rota = getRotaAdjustment(anchor, dateKey, daily);
  if (rota.contractedMinutes !== null) return rota.contractedMinutes;
  return schedule.working_days.includes(londonWeekday(dateKey)) ? daily : 0;
}

describe("rota cutover — config path ≡ legacy anchor path (original org)", () => {
  it("matches every day across a ±2-cycle window for a rota-enrolled employee", () => {
    const rota = rotaFor("A"); // group A, anchored on DMBC_ANCHOR
    for (const dateKey of eachDay("2026-05-01", "2026-09-30")) {
      const config = contractedMinutesForDay([fullTime], dateKey, false, rota);
      const legacy = legacyContracted(fullTime, DMBC_ANCHOR, dateKey);
      expect(config, `mismatch on ${dateKey}`).toBe(legacy);
    }
  });

  it("matches the legacy no-rota path for an unenrolled employee (no context)", () => {
    for (const dateKey of eachDay("2026-05-01", "2026-09-30")) {
      const config = contractedMinutesForDay([fullTime], dateKey, false, null);
      const legacy = legacyContracted(fullTime, null, dateKey);
      expect(config, `mismatch on ${dateKey}`).toBe(legacy);
    }
  });

  it("preserves the neutral 5-week cycle sum (7 half-days + comp Tuesdays net to full weeks)", () => {
    const rota = rotaFor("A");
    let total = 0;
    for (const dateKey of eachDay("2026-07-11", "2026-08-14")) {
      // One full 35-day cycle from the anchor.
      total += contractedMinutesForDay([fullTime], dateKey, false, rota);
    }
    // 5 working weeks Mon–Fri = 25 × 444, minus one comp Tuesday (−444), plus one
    // worked weekend (Sat+Sun at 222 each = 444) → nets to exactly 25 × 444.
    expect(total).toBe(25 * 444);
  });
});
