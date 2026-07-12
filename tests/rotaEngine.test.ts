import { describe, it, expect } from "vitest";
import {
  buildRotaPatternConfig,
  cyclePosition,
  activeGroupId,
  resolveRota,
} from "@/domain/rota/rotaEngine";

// The DMBC 5-week weekend rota expressed as engine config — a literal encoding
// of what migration 0004 seeds. Anchor '2026-07-11' is a known rota Saturday, so
// group A (slot 0) is the on-duty group for the period starting that day.
//
// This used to be validated by day-by-day equivalence against the now-deleted
// legacy getRotaAdjustment(); that proof is preserved in docs/ROTA-CUTOVER.md.
// These are standalone unit tests of the engine's expected values.
const GROUPS = ["A", "B", "C", "D", "E"];
const CONFIG = buildRotaPatternConfig(
  { cycle_length: 5, cycle_unit: "week", cycle_anchor_date: "2026-07-11" },
  GROUPS.map((g, position) => ({ position, group_id: g })),
  [
    { day_offset: 0, kind: "rota_saturday", fraction_of_standard: 0.5 },
    { day_offset: 1, kind: "rota_sunday", fraction_of_standard: 0.5 },
    { day_offset: 3, kind: "comp_tuesday", fraction_of_standard: 0 },
  ],
);

const DAILY = 444; // full-timer standard day; half = 222

describe("rotaEngine — whose turn", () => {
  it("advances one position per week and wraps at the cycle length", () => {
    expect(cyclePosition(CONFIG, "2026-07-11").position).toBe(0);
    expect(cyclePosition(CONFIG, "2026-07-18").position).toBe(1); // +1 week
    expect(cyclePosition(CONFIG, "2026-08-15").position).toBe(0); // +5 weeks wraps
    expect(cyclePosition(CONFIG, "2026-07-04").position).toBe(4); // -1 week wraps back
  });

  it("reports the day's offset within the active (Sat→Fri) period", () => {
    expect(cyclePosition(CONFIG, "2026-07-11").dayOffsetInPeriod).toBe(0); // Sat
    expect(cyclePosition(CONFIG, "2026-07-12").dayOffsetInPeriod).toBe(1); // Sun
    expect(cyclePosition(CONFIG, "2026-07-14").dayOffsetInPeriod).toBe(3); // Tue
  });

  it("names the on-duty group for a period", () => {
    expect(activeGroupId(CONFIG, "2026-07-11")).toBe("A");
    expect(activeGroupId(CONFIG, "2026-07-18")).toBe("B");
    expect(activeGroupId(CONFIG, "2026-06-06")).toBe("A"); // -5 weeks
  });
});

describe("rotaEngine — resolveRota (DMBC weekend rota)", () => {
  it("returns standard for an unenrolled (null-group) employee", () => {
    expect(resolveRota(CONFIG, null, "2026-07-11", DAILY)).toEqual({
      kind: "standard",
      contractedMinutes: null,
      isEmployeeActive: false,
    });
  });

  it("flags the on-duty group's Saturday and Sunday as half-days", () => {
    expect(resolveRota(CONFIG, "A", "2026-07-11", DAILY)).toMatchObject({
      kind: "rota_saturday",
      contractedMinutes: 222,
      isEmployeeActive: true,
    });
    expect(resolveRota(CONFIG, "A", "2026-07-12", DAILY)).toMatchObject({
      kind: "rota_sunday",
      contractedMinutes: 222,
    });
  });

  it("flags the compensating Tuesday (offset 3) as a 0-minute day", () => {
    expect(resolveRota(CONFIG, "A", "2026-07-14", DAILY)).toMatchObject({
      kind: "comp_tuesday",
      contractedMinutes: 0,
      isEmployeeActive: true,
    });
  });

  it("repeats every 5-week cycle forwards and backwards", () => {
    // +5 weeks (35 days): group A is on duty again.
    expect(resolveRota(CONFIG, "A", "2026-08-15", DAILY).kind).toBe("rota_saturday");
    expect(resolveRota(CONFIG, "A", "2026-08-18", DAILY).kind).toBe("comp_tuesday");
    // -5 weeks (before the anchor).
    expect(resolveRota(CONFIG, "A", "2026-06-06", DAILY).kind).toBe("rota_saturday");
    expect(resolveRota(CONFIG, "A", "2026-06-09", DAILY).kind).toBe("comp_tuesday");
    // +10 weeks (70 days out) still lands on A's Saturday.
    expect(resolveRota(CONFIG, "A", "2026-09-19", DAILY).kind).toBe("rota_saturday");
  });

  it("does not flag off-cycle Saturdays/Tuesdays for a group", () => {
    // A week later it is group B's turn, so group A sees standard days.
    expect(resolveRota(CONFIG, "A", "2026-07-18", DAILY).kind).toBe("standard"); // Sat +7
    expect(resolveRota(CONFIG, "A", "2026-07-21", DAILY).kind).toBe("standard"); // Tue +7
    expect(resolveRota(CONFIG, "A", "2026-07-15", DAILY).kind).toBe("standard"); // Wed
    expect(resolveRota(CONFIG, "A", "2026-09-26", DAILY).kind).toBe("standard"); // Sat +77, off-cycle
  });

  it("only overrides the employee whose group is on duty", () => {
    // 2026-07-11 is group A's Saturday; group B sees a standard day.
    expect(resolveRota(CONFIG, "A", "2026-07-11", DAILY).kind).toBe("rota_saturday");
    expect(resolveRota(CONFIG, "B", "2026-07-11", DAILY).kind).toBe("standard");
    // The following week flips: group B works, group A is standard.
    expect(resolveRota(CONFIG, "B", "2026-07-18", DAILY).kind).toBe("rota_saturday");
    expect(resolveRota(CONFIG, "A", "2026-07-18", DAILY).kind).toBe("standard");
  });

  it("scales effect overrides to a part-timer's standard day", () => {
    // A part-timer with a 360-min standard day gets a 180-min rota half-day.
    expect(resolveRota(CONFIG, "A", "2026-07-11", 360).contractedMinutes).toBe(180);
    expect(resolveRota(CONFIG, "A", "2026-07-14", 360).contractedMinutes).toBe(0);
  });
});
