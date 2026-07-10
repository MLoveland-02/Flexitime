import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdminApi } from "@/lib/auth/requireAdminApi";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { buildBalances } from "@/domain/balance/balanceEngine";
import { londonDateKey } from "@/lib/time/london";

// GET /admin/export/sar?employee_id=
// Single-employee full history for a Subject Access Request (spec §2.4): raw
// entries + corrections + audit log + holidays + bookings + schedules +
// balances, in one JSON download. Admin only.
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.ok) return guard.response;

  const employeeId = request.nextUrl.searchParams.get("employee_id");
  if (!employeeId) return new Response("employee_id required", { status: 400 });

  const supabase = await createSupabaseServerClient();

  const { data: employee } = await supabase
    .from("employee").select("*").eq("id", employeeId).single();
  if (!employee) return new Response("Employee not found", { status: 404 });

  const [{ data: schedules }, { data: entries }, { data: holidays }, { data: bookings }, { data: corrections }] =
    await Promise.all([
      supabase.from("employee_schedule").select("*").eq("employee_id", employeeId).order("effective_from"),
      supabase.from("time_entry").select("*").eq("employee_id", employeeId).order("clock_in_at"),
      supabase.from("holiday_entry").select("*").eq("employee_id", employeeId).order("date"),
      supabase.from("flexi_booking").select("*").eq("employee_id", employeeId).order("date"),
      supabase.from("correction_request").select("*").eq("employee_id", employeeId).order("created_at"),
    ]);

  // Flexi balances are computed live (no stored snapshots) — derive the monthly
  // period rows so the SAR reflects the actual figures the employee has seen.
  const ctx = await loadEmployeeContext(supabase, employeeId);
  const balances = ctx
    ? buildBalances(ctx.calcInput, ctx.calcInput.employmentStart, londonDateKey(new Date()))
    : [];

  // Audit entries whose subject is this employee: any log targeting one of their
  // records (time entries, correction requests, bookings) or the employee row.
  const targetIds = [
    employeeId,
    ...(entries ?? []).map((e) => e.id),
    ...(corrections ?? []).map((c) => c.id),
    ...(bookings ?? []).map((b) => b.id),
  ];
  const { data: audit } = await supabase
    .from("audit_log")
    .select("*")
    .in("target_id", targetIds)
    .order("created_at");

  const payload = {
    generated_at: new Date().toISOString(),
    subject_access_request_for: { id: employee.id, name: employee.name, email: employee.email },
    employee,
    schedules: schedules ?? [],
    time_entries: entries ?? [],
    holidays: holidays ?? [],
    flexi_bookings: bookings ?? [],
    correction_requests: corrections ?? [],
    flexi_balances: balances,
    audit_log: audit ?? [],
  };

  const filename = `sar-${employee.name}-${new Date().toISOString().slice(0, 10)}.json`.replace(/\s+/g, "_");
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
