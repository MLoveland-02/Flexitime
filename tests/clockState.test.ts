import { describe, it, expect } from "vitest";
import {
  entryWorkedMinutes,
  hasOpenSession,
  openSession,
  workedMinutesByDay,
  type RawTimeEntry,
} from "@/domain/time/clockState";

const entry = (
  clock_in_at: string,
  clock_out_at: string | null,
  break_minutes = 0,
): RawTimeEntry => ({ clock_in_at, clock_out_at, break_minutes });

describe("open session detection", () => {
  it("detects an entry with no clock-out", () => {
    const entries = [
      entry("2026-07-09T08:00:00Z", "2026-07-09T12:00:00Z"),
      entry("2026-07-09T13:00:00Z", null),
    ];
    expect(hasOpenSession(entries)).toBe(true);
    expect(openSession(entries)?.clock_in_at).toBe("2026-07-09T13:00:00Z");
  });

  it("reports no open session when all entries are closed", () => {
    expect(hasOpenSession([entry("2026-07-09T08:00:00Z", "2026-07-09T16:00:00Z")])).toBe(
      false,
    );
  });
});

describe("worked minutes", () => {
  it("subtracts a manually clocked break", () => {
    // 09:00–17:30 = 510 min, minus 30 min break = 480
    expect(entryWorkedMinutes(entry("2026-07-09T08:00:00Z", "2026-07-09T16:30:00Z", 30))).toBe(
      480,
    );
  });

  it("sums multiple entries onto one London day", () => {
    const map = workedMinutesByDay([
      entry("2026-07-09T08:00:00Z", "2026-07-09T11:00:00Z"), // 180
      entry("2026-07-09T12:00:00Z", "2026-07-09T16:00:00Z"), // 240
    ]);
    expect(map.get("2026-07-09")).toBe(420);
  });

  it("attributes a midnight-crossing shift to the clock-in day", () => {
    // 23:30 BST 9 Jul → 01:30 BST 10 Jul; no night-shift on this team, so the
    // whole 120 min belongs to the start day (spec §1/§6).
    const map = workedMinutesByDay([
      entry("2026-07-09T22:30:00Z", "2026-07-10T00:30:00Z"),
    ]);
    expect(map.get("2026-07-09")).toBe(120);
    expect(map.has("2026-07-10")).toBe(false);
  });

  it("ignores open sessions in the daily totals", () => {
    expect(workedMinutesByDay([entry("2026-07-09T08:00:00Z", null)]).size).toBe(0);
  });
});
