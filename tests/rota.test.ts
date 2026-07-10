import { describe, it, expect } from "vitest";
import { getRotaAdjustment } from "@/domain/rota/rotaPattern";

// Full-timer standard day = 37h / 5 = 7.4h = 444 min; half-day = 222.
const DAILY = 444;
const ANCHOR = "2026-07-11"; // a known rota Saturday

describe("getRotaAdjustment", () => {
  it("returns standard (no override) when not on the rota", () => {
    expect(getRotaAdjustment(null, ANCHOR, DAILY)).toEqual({
      kind: "standard",
      contractedMinutes: null,
    });
  });

  it("flags the anchor Saturday and Sunday as half-days", () => {
    expect(getRotaAdjustment(ANCHOR, "2026-07-11", DAILY)).toEqual({
      kind: "rota_saturday",
      contractedMinutes: 222,
    });
    expect(getRotaAdjustment(ANCHOR, "2026-07-12", DAILY)).toEqual({
      kind: "rota_sunday",
      contractedMinutes: 222,
    });
  });

  it("flags the compensating Tuesday (Sat+3) as a 0-hour day", () => {
    expect(getRotaAdjustment(ANCHOR, "2026-07-14", DAILY)).toEqual({
      kind: "comp_tuesday",
      contractedMinutes: 0,
    });
  });

  it("repeats every 35 days forwards and backwards from the anchor", () => {
    // +35 days
    expect(getRotaAdjustment(ANCHOR, "2026-08-15", DAILY).kind).toBe("rota_saturday");
    expect(getRotaAdjustment(ANCHOR, "2026-08-18", DAILY).kind).toBe("comp_tuesday");
    // -35 days (before the anchor)
    expect(getRotaAdjustment(ANCHOR, "2026-06-06", DAILY).kind).toBe("rota_saturday");
    expect(getRotaAdjustment(ANCHOR, "2026-06-09", DAILY).kind).toBe("comp_tuesday");
  });

  it("does not flag off-cycle Saturdays or Tuesdays", () => {
    expect(getRotaAdjustment(ANCHOR, "2026-07-18", DAILY).kind).toBe("standard"); // Sat +7
    expect(getRotaAdjustment(ANCHOR, "2026-07-21", DAILY).kind).toBe("standard"); // Tue +7
    expect(getRotaAdjustment(ANCHOR, "2026-07-15", DAILY).kind).toBe("standard"); // Wed
  });

  it("scales the half-day to a part-timer's standard day", () => {
    // A part-timer with a 6h standard day gets a 3h rota half-day.
    expect(getRotaAdjustment(ANCHOR, "2026-07-11", 360).contractedMinutes).toBe(180);
  });
});
