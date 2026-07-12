import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { WorkingDaysPicker } from "@/components/WorkingDaysPicker";
import { cn } from "@/lib/cn";
import { computeMemberSummary, type MemberSummary } from "@/lib/data/teamSummary";
import { londonDateKey } from "@/lib/time/london";
import { formatBalance, formatDateKey } from "@/lib/format";
import { addEmployee } from "./actions";

const WTR_TONE = { ok: "neutral", approaching: "warn", exceeding: "danger" } as const;

function FlagPills({ m }: { m: MemberSummary }) {
  const pills: { text: string; tone: "warn" | "danger" }[] = [];
  if (m.openFromPriorDay || m.missedDays.length > 0) {
    pills.push({ text: `Missed clock (${m.missedDays.length + (m.openFromPriorDay ? 1 : 0)})`, tone: "warn" });
  }
  if (m.coreBreachDays.length > 0) pills.push({ text: `Core breach (${m.coreBreachDays.length})`, tone: "warn" });
  if (!m.wtrOptedOut && m.wtrLevel !== "ok") pills.push({ text: `WTR ${m.wtrLevel}`, tone: "danger" });
  if (pills.length === 0) return <span className="text-xs text-muted">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {pills.map((p) => <Badge key={p.text} tone={p.tone}>{p.text}</Badge>)}
    </div>
  );
}

const th = "px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted";
const td = "px-4 py-3";

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { userId, employee } = await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();
  const { ok, error } = await searchParams;
  const todayKey = londonDateKey(new Date());

  const { data: reports } = await supabase
    .from("employee").select("id, name").eq("manager_id", userId).eq("active", true).order("name");

  const summaries = (
    await Promise.all((reports ?? []).map((r) => computeMemberSummary(supabase, r.id, todayKey)))
  ).filter((s): s is MemberSummary => s !== null);

  const balanceById = new Map(summaries.map((s) => [s.employee.id, s.cappedMinutes]));
  const nameById = new Map(summaries.map((s) => [s.employee.id, s.employee.name]));
  const reportIds = (reports ?? []).map((r) => r.id);
  const { data: pendingBookings } = reportIds.length
    ? await supabase
        .from("flexi_booking")
        .select("id, employee_id, date, hours_requested, status")
        .in("employee_id", reportIds).eq("status", "pending").order("date")
    : { data: [] };

  return (
    <RoleShell employee={employee}>
      <PageHeader title="Team" description={`${summaries.length} team member${summaries.length === 1 ? "" : "s"}`} />

      {ok ? <Alert tone="ok" className="mt-4">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

      <Card className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-hairline">
            <tr>
              <th className={th}>Employee</th>
              <th className={th}>Now</th>
              <th className={th}>Balance</th>
              <th className={th}>True</th>
              <th className={th}>WTR avg</th>
              <th className={th}>Flags</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {summaries.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-6 text-muted">No team members yet.</td></tr>
            ) : (
              summaries.map((m) => (
                <tr key={m.employee.id} className="hover:bg-slate-50">
                  <td className={td}>
                    <Link href={`/team/${m.employee.id}`} className="font-semibold text-brand hover:underline">
                      {m.employee.name}
                    </Link>
                  </td>
                  <td className={td}>
                    {m.clockedIn ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-success">
                        <span className="h-2 w-2 rounded-full bg-success" /> In
                      </span>
                    ) : (
                      <span className="text-muted">Out</span>
                    )}
                  </td>
                  <td className={cn(td, "font-semibold tabular-nums", m.cappedMinutes > 0 ? "text-success" : m.cappedMinutes < 0 ? "text-danger" : "")}>
                    {formatBalance(m.cappedMinutes)}
                  </td>
                  <td className={cn(td, "tabular-nums text-muted")}>
                    {m.trueMinutes !== m.cappedMinutes ? formatBalance(m.trueMinutes) : "—"}
                  </td>
                  <td className={td}>
                    {m.wtrOptedOut ? (
                      <span className="text-xs text-muted">opted out</span>
                    ) : (
                      <Badge tone={WTR_TONE[m.wtrLevel]}>{m.wtrAverageHours.toFixed(1)}h</Badge>
                    )}
                  </td>
                  <td className={td}><FlagPills m={m} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <div className="mt-8">
        <SectionLabel>Pending flexi bookings</SectionLabel>
        {(pendingBookings ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">No pending booking requests.</p>
        ) : (
          <Card className="mt-2 divide-y divide-hairline text-sm">
            {(pendingBookings ?? []).map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  <span className="font-medium">{nameById.get(b.employee_id) ?? "—"}</span> ·{" "}
                  {formatDateKey(b.date)} · <span className="tabular-nums">{b.hours_requested}h</span>
                </span>
                <span className="text-xs text-muted">
                  Balance {formatBalance(balanceById.get(b.employee_id) ?? 0)}
                  <Link href="/approvals" className="ml-2 font-medium text-brand underline">Review →</Link>
                </span>
              </div>
            ))}
          </Card>
        )}
      </div>

      <div className="mt-8">
        <SectionLabel>Add employee</SectionLabel>
        <Card className="mt-2 max-w-xl p-5">
          <form action={addEmployee} className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><input name="name" required className={control} /></Field>
              <Field label="Email"><input name="email" type="email" required className={control} /></Field>
              <Field label="Temporary password"><input name="password" type="text" required className={control} /></Field>
              <Field label="Start date"><input name="employment_start_date" type="date" required className={control} /></Field>
              <Field label="Contracted hours/week"><input name="contracted_hours_per_week" type="number" step="0.1" min="0" defaultValue="37" required className={control} /></Field>
              <Field label="Annual leave (hours)" hint="FTE — pro-rated automatically"><input name="annual_leave_entitlement_hours" type="number" step="0.1" min="0" required className={control} /></Field>
            </div>
            <fieldset>
              <legend className="text-sm font-medium">Working days</legend>
              <div className="mt-2">
                <WorkingDaysPicker />
              </div>
            </fieldset>
            <Button type="submit" className="justify-self-start">Add employee</Button>
          </form>
        </Card>
      </div>
    </RoleShell>
  );
}
