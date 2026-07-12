import { describe, it, expect, vi } from "vitest";
import { insertLeaveEntitlement } from "@/lib/data/leaveEntitlement";

// The shared helper is what BOTH the CSV import and the Add-employee form call to
// create a leave entitlement, so testing it here covers "entitlement is created
// correctly" for the add-employee path (Phase 6 finding #1).
function mockAdmin(result: { error: unknown }) {
  const insert = vi.fn().mockResolvedValue(result);
  const from = vi.fn().mockReturnValue({ insert });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: { from } as any, from, insert };
}

describe("insertLeaveEntitlement", () => {
  it("inserts an FTE annual entitlement row for the employee, effective from the given date", async () => {
    const m = mockAdmin({ error: null });
    const { error } = await insertLeaveEntitlement(m.client, "emp-1", "2026-04-06", 259);
    expect(error).toBeNull();
    expect(m.from).toHaveBeenCalledWith("leave_entitlement");
    expect(m.insert).toHaveBeenCalledWith({
      employee_id: "emp-1",
      effective_from: "2026-04-06",
      annual_hours: 259, // stored as FTE — pro-rated at read time, never pre-prorated
    });
  });

  it("returns the Supabase error unchanged so the caller can roll back its unit of work", async () => {
    const err = { code: "23505", message: "duplicate" };
    const m = mockAdmin({ error: err });
    const { error } = await insertLeaveEntitlement(m.client, "emp-1", "2026-04-06", 100);
    expect(error).toBe(err);
  });
});
