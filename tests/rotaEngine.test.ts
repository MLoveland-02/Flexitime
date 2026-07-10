import { describe, it, expect } from "vitest";
import {
  buildRotaPatternConfig,
  cyclePosition,
  activeGroupId,
  resolveRota,
} from "@/domain/rota/rotaEngine";
import { getRotaAdjustment } from "@/domain/rota/rotaPattern";
import { eachDay } from "@/lib/time/london";

// The DMBC 5-week weekend rota expressed as engine config — a literal encoding
// of what migration 0004 seeds. Anchor '2026-07-11' is the same known rota
// Saturday used by rotaPattern.ts's tests, so its group (slot 0, "A") is the
// equivalent of an employee whose rota_anchor_saturday is that date.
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

const ANCHOR = "2026-07-11";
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

describe("rotaEngine — equivalence with the hardcoded weekend rota", () => {
  // Group A ≡ an employee anchored on 2026-07-11. Across a full ±2 cycle window
  // the engine must reproduce getRotaAdjustment exactly for that employee.
  it("matches getRotaAdjustment for every day of a ±2-cycle window", () => {
    for (const dateKey of eachDay("2026-05-01", "2026-09-30")) {
      const engine = resolveRota(CONFIG, "A", dateKey, DAILY);
      const legacy = getRotaAdjustment(ANCHOR, dateKey, DAILY);
      expect({ kind: engine.kind, contractedMinutes: engine.contractedMinutes }).toEqual({
        kind: legacy.kind,
        contractedMinutes: legacy.contractedMinutes,
      });
    }
  });

  it("returns standard for an unenrolled (null-group) employee", () => {
    expect(resolveRota(CONFIG, null, ANCHOR, DAILY)).toEqual({
      kind: "standard",
      contractedMinutes: null,
      isEmployeeActive: false,
    });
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
    expect(resolveRota(CONFIG, "A", "2026-07-11", 360).contractedMinutes).toBe(180);
    expect(resolveRota(CONFIG, "A", "2026-07-14", 360).contractedMinutes).toBe(0);
  });
});
