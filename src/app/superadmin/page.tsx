import { requireRole } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { formatDateKey } from "@/lib/format";
import { createOrganization } from "./actions";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const th = "px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted";
const td = "px-3 py-3 align-top";

export default async function SuperadminPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("superadmin");
  const { ok, error } = await searchParams;

  // Superadmin is cross-org, so RLS (which scopes to one org) can't serve this —
  // read via the service-role client after the in-app role gate above.
  const admin = createSupabaseAdminClient();
  const [{ data: orgs }, { data: emps }] = await Promise.all([
    admin
      .from("organization")
      .select("id, name, created_at, leave_year_start_month, leave_year_start_day")
      .order("created_at", { ascending: true }),
    admin.from("employee").select("org_id, role"),
  ]);

  const counts = new Map<string, { admins: number; employees: number }>();
  for (const e of emps ?? []) {
    if (!e.org_id) continue;
    const c = counts.get(e.org_id) ?? { admins: 0, employees: 0 };
    c.employees += 1;
    if (e.role === "admin") c.admins += 1;
    counts.set(e.org_id, c);
  }

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Organizations"
        description="Platform administration: create tenants and invite each org's first admin."
      />

      {ok ? <Alert tone="ok" className="mt-4 max-w-2xl">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-2xl">{error}</Alert> : null}

      <div className="mt-6">
        <SectionLabel>All organizations ({orgs?.length ?? 0})</SectionLabel>
        <Card className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hairline">
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Admins</th>
                <th className={th}>Employees</th>
                <th className={th}>Leave year</th>
                <th className={th}>Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {(orgs ?? []).map((o) => {
                const c = counts.get(o.id) ?? { admins: 0, employees: 0 };
                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className={`${td} font-semibold`}>{o.name}</td>
                    <td className={td}>{c.admins}</td>
                    <td className={td}>{c.employees}</td>
                    <td className={td}>{o.leave_year_start_day} {MONTHS[o.leave_year_start_month - 1]}</td>
                    <td className={td}>{formatDateKey(String(o.created_at).slice(0, 10))}</td>
                  </tr>
                );
              })}
              {(orgs ?? []).length === 0 ? (
                <tr><td className={`${td} text-muted`} colSpan={5}>No organizations yet.</td></tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="mt-8">
        <SectionLabel>Create organization</SectionLabel>
        <Card className="mt-2 max-w-2xl p-5">
          <form action={createOrganization} className="grid gap-4 text-sm">
            <Field label="Organization name"><input name="name" required className={control} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Leave-year start month">
                <select name="leave_year_start_month" defaultValue="1" className={control}>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </Field>
              <Field label="Leave-year start day">
                <input name="leave_year_start_day" type="number" min="1" max="31" defaultValue="1" required className={control} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First admin email"><input name="admin_email" type="email" required className={control} /></Field>
              <Field label="First admin name" hint="optional"><input name="admin_name" className={control} /></Field>
            </div>
            <p className="text-xs text-muted">
              The admin receives a Supabase invite email to set their own password. They then
              add their own schedule, team and (optionally) a rota pattern.
            </p>
            <Button type="submit" className="justify-self-start">Create organization &amp; invite admin</Button>
          </form>
        </Card>
      </div>
    </RoleShell>
  );
}
