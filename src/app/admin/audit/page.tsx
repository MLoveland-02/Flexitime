import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Badge, Field, PageHeader, control } from "@/components/ui";

const ACTIONS = [
  "correction_approved", "correction_rejected",
  "booking_approved", "booking_rejected",
  "role_changed", "manager_reassigned",
  "employee_offboarded", "employee_reactivated",
  "privacy_notice_published",
];

const th = "px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted";
const td = "px-3 py-3 align-top";

function summarise(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    return Object.entries(v as Record<string, unknown>)
      .map(([k, val]) => `${k}: ${val === null ? "∅" : val}`)
      .join(", ");
  }
  return String(v);
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ actor?: string; action?: string; from?: string; to?: string }>;
}) {
  const { employee } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const { actor, action, from, to } = await searchParams;

  const { data: employees } = await supabase.from("employee").select("id, name").order("name");
  const nameById = new Map((employees ?? []).map((e) => [e.id, e.name]));

  let query = supabase
    .from("audit_log")
    .select("id, actor_id, action, target_type, target_id, old_value, new_value, reason, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (actor) query = query.eq("actor_id", actor);
  if (action) query = query.eq("action", action);
  if (from) query = query.gte("created_at", `${from}T00:00:00Z`);
  if (to) query = query.lte("created_at", `${to}T23:59:59Z`);

  const { data: rows } = await query;

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Audit log"
        description="Immutable record of every correction, approval and admin change."
        actions={<Link href="/admin"><Button variant="secondary" size="sm">← Admin</Button></Link>}
      />

      <Card className="mt-6 p-4">
        <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
          <Field label="Actor">
            <select name="actor" defaultValue={actor ?? ""} className={control}>
              <option value="">Anyone</option>
              {(employees ?? []).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </Field>
          <Field label="Action">
            <select name="action" defaultValue={action ?? ""} className={control}>
              <option value="">Any</option>
              {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="date" name="from" defaultValue={from ?? ""} className={control} /></Field>
          <Field label="To"><input type="date" name="to" defaultValue={to ?? ""} className={control} /></Field>
          <Button type="submit">Filter</Button>
          <Link href="/admin/audit" className="pb-2 text-sm text-muted underline">Clear</Link>
        </form>
      </Card>

      <Card className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-hairline">
            <tr>
              <th className={th}>When</th>
              <th className={th}>Actor</th>
              <th className={th}>Action</th>
              <th className={th}>Target</th>
              <th className={th}>Old → New</th>
              <th className={th}>Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {(rows ?? []).length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-6 text-muted">No audit entries match.</td></tr>
            ) : (
              (rows ?? []).map((r) => (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap text-xs text-muted`}>
                    {new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Europe/London" })}
                  </td>
                  <td className={td}>{nameById.get(r.actor_id ?? "") ?? "—"}</td>
                  <td className={td}><Badge tone="brand">{r.action}</Badge></td>
                  <td className={`${td} text-xs text-muted`}>{r.target_type}</td>
                  <td className={`${td} text-xs`}>
                    <div className="text-muted">{summarise(r.old_value)}</div>
                    <div className="text-fg">{summarise(r.new_value)}</div>
                  </td>
                  <td className={`${td} text-xs text-muted`}>{r.reason ?? ""}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </RoleShell>
  );
}
