import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client — SERVER ONLY, bypasses RLS.
 *
 * Restrict use to operations that legitimately need company-wide access:
 *   - Admin/HR CSV + SAR exports (Phase 6)
 *   - Balance-engine writes to flexi_balance (Phase 3)
 *   - Provisioning auth users when a manager/admin adds an employee
 *
 * Do NOT import this from client components. Every call site must first
 * verify the caller's role via the RLS-scoped server client.
 */
export function createSupabaseAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (server-only).");
  }

  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
