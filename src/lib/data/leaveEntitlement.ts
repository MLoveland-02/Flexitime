// Shared provisioning helper: insert an employee's FTE annual leave entitlement,
// effective from a date. Used by BOTH the CSV bulk import and the single
// "Add employee" admin form so entitlement is created identically in both paths
// (FTE annual hours stored as-is; pro-rated at read time by leaveSummary — never
// a pre-prorated number). Returns the Supabase error (or null) so the caller can
// roll back its own unit of work.

import type { SupabaseClient } from "@supabase/supabase-js";

export async function insertLeaveEntitlement(
  admin: SupabaseClient,
  employeeId: string,
  effectiveFrom: string,
  annualHours: number,
): Promise<{ error: { code?: string; message?: string } | null }> {
  const { error } = await admin.from("leave_entitlement").insert({
    employee_id: employeeId,
    effective_from: effectiveFrom,
    annual_hours: annualHours,
  });
  return { error };
}
