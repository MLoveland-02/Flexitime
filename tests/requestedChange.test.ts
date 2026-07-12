import { describe, it, expect } from "vitest";
import {
  pickAllowedChange,
  CORRECTION_ALLOWED_FIELDS,
} from "@/domain/corrections/requestedChange";

describe("pickAllowedChange — correction whitelist (security F3)", () => {
  it("keeps the three whitelisted time_entry fields", () => {
    const change = {
      clock_in_at: "2026-07-01T08:00:00.000Z",
      clock_out_at: "2026-07-01T16:30:00.000Z",
      break_minutes: 30,
    };
    expect(pickAllowedChange(change)).toEqual(change);
  });

  it("drops an injected employee_id (would reassign worked time)", () => {
    const patch = pickAllowedChange({
      clock_in_at: "2026-07-01T08:00:00.000Z",
      employee_id: "victim-uuid",
      break_minutes: 15,
    });
    expect(patch).toEqual({
      clock_in_at: "2026-07-01T08:00:00.000Z",
      break_minutes: 15,
    });
    expect(patch).not.toHaveProperty("employee_id");
  });

  it("drops every non-whitelisted key (id, is_backdated, entry_type, created_at)", () => {
    const patch = pickAllowedChange({
      id: "some-other-entry",
      is_backdated: true,
      entry_type: "normal",
      created_at: "2000-01-01T00:00:00.000Z",
      clock_out_at: "2026-07-01T17:00:00.000Z",
    });
    expect(patch).toEqual({ clock_out_at: "2026-07-01T17:00:00.000Z" });
  });

  it("returns an empty patch for null / non-object input", () => {
    expect(pickAllowedChange(null)).toEqual({});
    expect(pickAllowedChange(undefined)).toEqual({});
    expect(pickAllowedChange("clock_in_at")).toEqual({});
    expect(pickAllowedChange(42)).toEqual({});
  });

  it("whitelist is exactly the three intended columns", () => {
    expect([...CORRECTION_ALLOWED_FIELDS]).toEqual([
      "clock_in_at",
      "clock_out_at",
      "break_minutes",
    ]);
  });
});
