import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { WorkingDaysPicker } from "@/components/WorkingDaysPicker";
import { formatDateKey } from "@/lib/format";
import { daysBetween, londonDateKey } from "@/lib/time/london";
import type { Employee } from "@/types/models";
import { addEmployeeAdmin, changeRole, reassignManager, setLeaver } from "./actions";

const compact = "rounded border border-hairline bg-surface px-2 py-1 text-xs";
const th = "px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted";
const td = "px-3 py-3 align-top";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const { ok, error } = await searchParams;

  const { data } = await supabase
    .from("employee")
    .select("id, name, email, role, manager_id, employment_start_date, employment_end_date, active")
    .order("name");
  const employees = (data ?? []) as Employee[];

  // Leavers stay in the DB — and remain reachable via the SAR/timesheet exports
  // below, which map over the full `employees` set — but drop off the active
  // roster 28 days after their last day. Within that grace window a leaver can
  // still be reactivated from the UI (setLeaver with an empty end date).
  const LEAVER_GRACE_DAYS = 28;
  const todayKey = londonDateKey(new Date());
  const daysSinceLeaving = (e: Employee): number | null =>
    e.employment_end_date ? daysBetween(e.employment_end_date, todayKey) : null;
  const withinGrace = (e: Employee): boolean => {
    const d = daysSinceLeaving(e);
    return d === null || d <= LEAVER_GRACE_DAYS;
  };

  const roster = employees.filter(withinGrace);
  const managers = roster.filter((e) => e.role === "manager" || e.role === "admin");

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Admin / HR"
        description="Company-wide employee management, exports and audit."
        actions={
          <div className="flex gap-2">
            <Link href="/admin/import"><Button variant="secondary" size="sm">Bulk import</Button></Link>
            <Link href="/admin/rota"><Button variant="secondary" size="sm">Rota pattern</Button></Link>
            <Link href="/admin/privacy"><Button variant="secondary" size="sm">Privacy notice</Button></Link>
            <Link href="/admin/audit"><Button variant="secondary" size="sm">Audit log</Button></Link>
          </div>
        }
      />

      {ok ? <Alert tone="ok" className="mt-4">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

      {/* Company-wide employees */}
      <div className="mt-6">
        <SectionLabel>All employees ({roster.length})</SectionLabel>
        <Card className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hairline">
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Role</th>
                <th className={th}>Manager</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {roster.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className={td}>
                    <div className="font-semibold">{e.name}</div>
                    <div className="text-xs text-muted">{e.email}</div>
                  </td>
                  <td className={td}>
                    <form action={changeRole} className="flex items-center gap-1">
                      <input type="hidden" name="employee_id" value={e.id} />
                      <select name="role" defaultValue={e.role} className={compact}>
                        <option value="employee">employee</option>
                        <option value="manager">manager</option>
                        <option value="admin">admin</option>
                      </select>
                      <Button type="submit" size="sm">Save</Button>
                    </form>
                  </td>
                  <td className={td}>
                    <form action={reassignManager} className="flex items-center gap-1">
                      <input type="hidden" name="employee_id" value={e.id} />
                      <select name="manager_id" defaultValue={e.manager_id ?? ""} className={compact}>
                        <option value="">— none —</option>
                        {managers.filter((m) => m.id !== e.id).map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                      <Button type="submit" size="sm">Save</Button>
                    </form>
                  </td>
                  <td className={td}>
                    {e.employment_end_date ? (
                      <div className="flex items-center gap-2">
                        <Badge tone="danger">Left {formatDateKey(e.employment_end_date)}</Badge>
                        {daysSinceLeaving(e)! <= LEAVER_GRACE_DAYS ? (
                          // Omitting employment_end_date makes setLeaver clear it
                          // (reactivate: sets active=true, audits employee_reactivated).
                          <form action={setLeaver}>
                            <input type="hidden" name="employee_id" value={e.id} />
                            <Button type="submit" variant="secondary" size="sm">Reactivate</Button>
                          </form>
                        ) : null}
                      </div>
                    ) : (
                      <form action={setLeaver} className="flex items-center gap-1">
                        <input type="hidden" name="employee_id" value={e.id} />
                        <input type="date" name="employment_end_date" className={compact} />
                        <Button type="submit" variant="secondary" size="sm">Set leaver</Button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {/* Exports */}
      <div className="mt-8">
        <SectionLabel>Exports</SectionLabel>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Card className="p-5">
            <form method="get" action="/admin/export/timesheet" className="text-sm">
              <p className="font-semibold">Timesheet CSV</p>
              <p className="text-xs text-muted">Official record. Leave employee blank for the whole company.</p>
              <div className="mt-3 grid gap-2">
                <select name="employee_id" className={control}>
                  <option value="">All employees</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
                <div className="flex gap-2">
                  <input type="date" name="from" className={control} />
                  <input type="date" name="to" className={control} />
                </div>
                <Button type="submit" className="justify-self-start">Download CSV</Button>
              </div>
            </form>
          </Card>

          <Card className="p-5">
            <form method="get" action="/admin/export/sar" className="text-sm">
              <p className="font-semibold">Subject Access Request (SAR)</p>
              <p className="text-xs text-muted">One employee&apos;s full history (entries, corrections, audit, more) as JSON.</p>
              <div className="mt-3 grid gap-2">
                <select name="employee_id" required className={control}>
                  <option value="">Select employee…</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
                <Button type="submit" className="justify-self-start">Download SAR</Button>
              </div>
            </form>
          </Card>
        </div>
      </div>

      {/* Add employee */}
      <div className="mt-8">
        <SectionLabel>Add employee</SectionLabel>
        <Card className="mt-2 max-w-2xl p-5">
          <form action={addEmployeeAdmin} className="grid gap-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><input name="name" required className={control} /></Field>
              <Field label="Email"><input name="email" type="email" required className={control} /></Field>
              <Field label="Temporary password"><input name="password" type="text" required className={control} /></Field>
              <Field label="Start date"><input name="employment_start_date" type="date" required className={control} /></Field>
              <Field label="Contracted hours/week"><input name="contracted_hours_per_week" type="number" step="0.1" min="0" defaultValue="37" required className={control} /></Field>
              <Field label="Role">
                <select name="role" defaultValue="employee" className={control}>
                  <option value="employee">employee</option>
                  <option value="manager">manager</option>
                  <option value="admin">admin</option>
                </select>
              </Field>
              <Field label="Manager">
                <select name="manager_id" className={control}>
                  <option value="">— none —</option>
                  {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </Field>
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
