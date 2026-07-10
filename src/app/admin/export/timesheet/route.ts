import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdminApi } from "@/lib/auth/requireAdminApi";
import { toCsv, csvResponse } from "@/lib/csv";
import { entryWorkedMinutes } from "@/domain/time/clockState";
import { londonDateKey } from "@/lib/time/london";

// GET /admin/export/timesheet?employee_id=&from=YYYY-MM-DD&to=YYYY-MM-DD
// Company-wide timesheet CSV (the official record). Optional filters: a single
// employee and/or a date range. Admin only.
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.ok) return guard.response;

  const params = request.nextUrl.searchParams;
  const employeeId = params.get("employee_id");
  const from = params.get("from"); // London date key
  const to = params.get("to");

  const supabase = await createSupabaseServerClient();

  const { data: employees } = await supabase.from("employee").select("id, name, email");
  const nameById = new Map((employees ?? []).map((e) => [e.id, e.name]));
  const emailById = new Map((employees ?? []).map((e) => [e.id, e.email]));

  let query = supabase
    .from("time_entry")
    .select("employee_id, clock_in_at, clock_out_at, break_minutes, entry_type, is_backdated")
    .order("clock_in_at", { ascending: true });
  if (employeeId) query = query.eq("employee_id", employeeId);
  if (from) query = query.gte("clock_in_at", `${from}T00:00:00Z`);
  if (to) query = query.lte("clock_in_at", `${to}T23:59:59Z`);

  const { data: entries } = await query;

  const headers = [
    "Employee", "Email", "Date", "Clock in", "Clock out",
    "Break (min)", "Worked (hrs)", "Type", "Backdated",
  ];
  const rows = (entries ?? []).map((e) => {
    const worked = e.clock_out_at ? (entryWorkedMinutes(e) / 60).toFixed(2) : "";
    const inLocal = new Date(e.clock_in_at).toLocaleString("en-GB", { timeZone: "Europe/London" });
    const outLocal = e.clock_out_at
      ? new Date(e.clock_out_at).toLocaleString("en-GB", { timeZone: "Europe/London" })
      : "";
    return [
      nameById.get(e.employee_id) ?? e.employee_id,
      emailById.get(e.employee_id) ?? "",
      londonDateKey(new Date(e.clock_in_at)),
      inLocal,
      outLocal,
      e.break_minutes,
      worked,
      e.entry_type,
      e.is_backdated ? "yes" : "",
    ];
  });

  const scope = employeeId ? nameById.get(employeeId) ?? "employee" : "company";
  const filename = `timesheet-${scope}-${from ?? "all"}-${to ?? "all"}.csv`.replace(/\s+/g, "_");
  return csvResponse(filename, toCsv(headers, rows));
}
