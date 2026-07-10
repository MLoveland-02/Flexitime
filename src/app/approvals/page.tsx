import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, PageHeader, SectionLabel, EmptyState } from "@/components/ui";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { currentBalance } from "@/domain/balance/currentBalance";
import { londonDateKey } from "@/lib/time/london";
import { formatBalance, formatDateKey } from "@/lib/format";
import { approveBooking, approveCorrection, rejectBooking, rejectCorrection } from "./actions";

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function describeChange(change: Record<string, unknown>): string {
  const parts: string[] = [];
  if (change.clock_in_at) parts.push(`in → ${fmt(String(change.clock_in_at))}`);
  if (change.clock_out_at) parts.push(`out → ${fmt(String(change.clock_out_at))}`);
  if (change.break_minutes !== undefined) parts.push(`break → ${change.break_minutes}m`);
  return parts.join(", ") || "—";
}

function ApproveReject({
  id,
  approve,
  reject,
}: {
  id: string;
  approve: (fd: FormData) => void;
  reject: (fd: FormData) => void;
}) {
  return (
    <div className="flex flex-shrink-0 gap-2">
      <form action={approve}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="success" size="sm">Approve</Button>
      </form>
      <form action={reject}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="secondary" size="sm">Reject</Button>
      </form>
    </div>
  );
}

export default async function ApprovalsPage() {
  const { userId, employee } = await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();
  const todayKey = londonDateKey(new Date());

  const { data: reports } = await supabase.from("employee").select("id, name").eq("manager_id", userId);
  const reportIds = (reports ?? []).map((r) => r.id);
  const nameById = new Map((reports ?? []).map((r) => [r.id, r.name]));

  if (reportIds.length === 0) {
    return (
      <RoleShell employee={employee}>
        <PageHeader title="Approvals" />
        <p className="mt-6 text-sm text-muted">No team members yet.</p>
      </RoleShell>
    );
  }

  const [{ data: corrections }, { data: bookings }] = await Promise.all([
    supabase
      .from("correction_request")
      .select("id, employee_id, time_entry_id, requested_change, reason")
      .in("employee_id", reportIds).eq("status", "pending").order("created_at"),
    supabase
      .from("flexi_booking")
      .select("id, employee_id, date, hours_requested")
      .in("employee_id", reportIds).eq("status", "pending").order("date"),
  ]);

  const entryIds = (corrections ?? []).map((c) => c.time_entry_id).filter(Boolean) as string[];
  const { data: targetEntries } = entryIds.length
    ? await supabase.from("time_entry").select("id, clock_in_at, clock_out_at, break_minutes").in("id", entryIds)
    : { data: [] };
  const entryById = new Map((targetEntries ?? []).map((e) => [e.id, e]));

  const bookingEmpIds = [...new Set((bookings ?? []).map((b) => b.employee_id))];
  const balanceByEmp = new Map<string, number>();
  for (const empId of bookingEmpIds) {
    const ctx = await loadEmployeeContext(supabase, empId);
    if (ctx) balanceByEmp.set(empId, currentBalance(ctx.calcInput, todayKey).cappedMinutes);
  }

  const pendingCount = (corrections ?? []).length + (bookings ?? []).length;

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Approvals"
        description={pendingCount === 0 ? "Nothing awaiting review." : `${pendingCount} awaiting review`}
      />

      <div className="mt-6">
        <SectionLabel>Correction requests</SectionLabel>
        {(corrections ?? []).length === 0 ? (
          <div className="mt-2"><EmptyState>No pending correction requests.</EmptyState></div>
        ) : (
          <Card className="mt-2 divide-y divide-hairline text-sm">
            {(corrections ?? []).map((c) => {
              const entry = c.time_entry_id ? entryById.get(c.time_entry_id) : null;
              return (
                <div key={c.id} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="font-semibold">{nameById.get(c.employee_id) ?? "—"}</p>
                    {entry ? (
                      <p className="text-xs text-muted">
                        Current: {fmt(entry.clock_in_at)} → {fmt(entry.clock_out_at)} (break {entry.break_minutes}m)
                      </p>
                    ) : null}
                    <p className="text-xs text-fg">Proposed: {describeChange(c.requested_change as Record<string, unknown>)}</p>
                    <p className="mt-1 text-xs text-muted">Reason: {c.reason}</p>
                  </div>
                  <ApproveReject id={c.id} approve={approveCorrection} reject={rejectCorrection} />
                </div>
              );
            })}
          </Card>
        )}
      </div>

      <div className="mt-8">
        <SectionLabel>Flexi booking requests</SectionLabel>
        {(bookings ?? []).length === 0 ? (
          <div className="mt-2"><EmptyState>No pending booking requests.</EmptyState></div>
        ) : (
          <Card className="mt-2 divide-y divide-hairline text-sm">
            {(bookings ?? []).map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <p className="font-semibold">{nameById.get(b.employee_id) ?? "—"}</p>
                  <p className="text-xs text-muted">
                    {formatDateKey(b.date)} · <span className="tabular-nums">{b.hours_requested}h</span> · current balance{" "}
                    {formatBalance(balanceByEmp.get(b.employee_id) ?? 0)}
                  </p>
                </div>
                <ApproveReject id={b.id} approve={approveBooking} reject={rejectBooking} />
              </div>
            ))}
          </Card>
        )}
      </div>
    </RoleShell>
  );
}
