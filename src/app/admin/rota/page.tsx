import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, EmptyState, control } from "@/components/ui";
import { londonDateKey } from "@/lib/time/london";
import type { Employee, RotaGroup, RotaPattern, RotaPatternSlot, RotaSlotEffect } from "@/types/models";
import {
  addGroup,
  assignMember,
  createPattern,
  deleteEffect,
  setEffect,
  setSlot,
  updatePattern,
} from "./actions";

const th = "px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted";
const td = "px-3 py-2 align-top";

export default async function RotaAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const { ok, error } = await searchParams;
  const todayKey = londonDateKey(new Date());

  // Org's active pattern (RLS scopes every query to the admin's org).
  const { data: patternRow } = await supabase
    .from("rota_pattern")
    .select("id, org_id, name, cycle_length, cycle_unit, cycle_anchor_date, active, created_at")
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const pattern = patternRow as RotaPattern | null;

  const { data: groupRows } = await supabase.from("rota_group").select("*").order("name");
  const groups = (groupRows ?? []) as RotaGroup[];

  let slots: RotaPatternSlot[] = [];
  let effects: RotaSlotEffect[] = [];
  if (pattern) {
    const [{ data: slotRows }, { data: effectRows }] = await Promise.all([
      supabase.from("rota_pattern_slot").select("*").eq("pattern_id", pattern.id).order("position"),
      supabase.from("rota_slot_effect").select("*").eq("pattern_id", pattern.id).order("day_offset"),
    ]);
    slots = (slotRows ?? []) as RotaPatternSlot[];
    effects = (effectRows ?? []) as RotaSlotEffect[];
  }

  const { data: empRows } = await supabase
    .from("employee")
    .select("id, name, email")
    .eq("active", true)
    .order("name");
  const employees = (empRows ?? []) as Pick<Employee, "id" | "name" | "email">[];

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "—";
  const slotFor = (pos: number) => slots.find((s) => s.position === pos);

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Rota pattern"
        description="Define this org's rotation: cycle, groups, which group is on each slot, and the per-day effect."
        actions={<Link href="/admin"><Button variant="secondary" size="sm">← Admin</Button></Link>}
      />

      {ok ? <Alert tone="ok" className="mt-4 max-w-3xl">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-3xl">{error}</Alert> : null}

      {!pattern ? (
        /* No pattern yet → create one. New orgs start with none (everyone standard). */
        <div className="mt-6">
          <SectionLabel>Create a rota pattern</SectionLabel>
          <Card className="mt-2 max-w-xl p-5">
            <form action={createPattern} className="grid gap-4">
              <Field label="Name"><input name="name" required className={control} defaultValue="Weekend rota" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cycle length"><input name="cycle_length" type="number" min="1" defaultValue="5" required className={control} /></Field>
                <Field label="Cycle unit">
                  <select name="cycle_unit" defaultValue="week" className={control}>
                    <option value="week">week</option>
                    <option value="day">day</option>
                  </select>
                </Field>
              </div>
              <Field label="Cycle anchor date" hint="first day of cycle position 0">
                <input name="cycle_anchor_date" type="date" defaultValue={todayKey} required className={control} />
              </Field>
              <Button type="submit" className="justify-self-start">Create pattern</Button>
            </form>
          </Card>
        </div>
      ) : (
        <div className="mt-6 space-y-8">
          {/* Pattern basics */}
          <div>
            <SectionLabel>
              Pattern · {pattern.name} {pattern.active ? <Badge tone="success">active</Badge> : <Badge tone="neutral">inactive</Badge>}
            </SectionLabel>
            <Card className="mt-2 max-w-xl p-5">
              <form action={updatePattern} className="grid gap-4">
                <input type="hidden" name="pattern_id" value={pattern.id} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label={`Cycle length (${pattern.cycle_unit}s)`}>
                    <input name="cycle_length" type="number" min="1" defaultValue={pattern.cycle_length} required className={control} />
                  </Field>
                  <Field label="Anchor date">
                    <input name="cycle_anchor_date" type="date" defaultValue={pattern.cycle_anchor_date} required className={control} />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={pattern.active} className="accent-brand" /> Active
                </label>
                <Button type="submit" variant="secondary" className="justify-self-start">Save pattern</Button>
              </form>
            </Card>
          </div>

          {/* Groups */}
          <div>
            <SectionLabel>Groups ({groups.length})</SectionLabel>
            <Card className="mt-2 max-w-xl p-5">
              {groups.length > 0 ? (
                <div className="mb-3 flex flex-wrap gap-2">
                  {groups.map((g) => <Badge key={g.id} tone="brand">{g.name}</Badge>)}
                </div>
              ) : <p className="mb-3 text-sm text-muted">No groups yet.</p>}
              <form action={addGroup} className="flex items-end gap-2">
                <Field label="New group name"><input name="name" required className={control} /></Field>
                <Button type="submit">Add group</Button>
              </form>
            </Card>
          </div>

          {/* Slots: position → group */}
          <div>
            <SectionLabel>Slots · which group is on each cycle position</SectionLabel>
            <Card className="mt-2 max-w-xl p-5">
              {groups.length === 0 ? (
                <p className="text-sm text-muted">Add a group first.</p>
              ) : (
                <div className="grid gap-2">
                  {Array.from({ length: pattern.cycle_length }, (_, pos) => (
                    <form key={pos} action={setSlot} className="flex items-center gap-2">
                      <input type="hidden" name="pattern_id" value={pattern.id} />
                      <input type="hidden" name="position" value={pos} />
                      <span className="w-24 text-sm text-muted">Position {pos}</span>
                      <select name="group_id" defaultValue={slotFor(pos)?.group_id ?? ""} className={control}>
                        <option value="">— unassigned —</option>
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                      <Button type="submit" size="sm" variant="secondary">Set</Button>
                    </form>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Effects: day_offset → fraction of standard */}
          <div>
            <SectionLabel>Effects · what the on-duty group&apos;s day looks like</SectionLabel>
            <Card className="mt-2 max-w-2xl overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-hairline">
                  <tr>
                    <th className={th}>Day offset</th>
                    <th className={th}>Label (kind)</th>
                    <th className={th}>Fraction of standard</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {effects.map((e) => (
                    <tr key={e.id}>
                      <td className={td}>{e.day_offset}</td>
                      <td className={td}>{e.kind}</td>
                      <td className={td}>{Number(e.fraction_of_standard)}</td>
                      <td className={td}>
                        <form action={deleteEffect}>
                          <input type="hidden" name="effect_id" value={e.id} />
                          <Button type="submit" size="sm" variant="ghost">Remove</Button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-hairline p-4">
                <form action={setEffect} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="pattern_id" value={pattern.id} />
                  <Field label="Day offset"><input name="day_offset" type="number" min="0" required className={`${control} w-24`} /></Field>
                  <Field label="Label"><input name="kind" required placeholder="rota_saturday" className={control} /></Field>
                  <Field label="Fraction" hint="0.5 = half day, 0 = off">
                    <input name="fraction_of_standard" type="number" step="0.001" min="0" required className={`${control} w-28`} />
                  </Field>
                  <Button type="submit">Save effect</Button>
                </form>
              </div>
            </Card>
          </div>

          {/* Membership assignment (effective-dated) */}
          <div>
            <SectionLabel>Assign employees to groups · applies forward only</SectionLabel>
            <Card className="mt-2 max-w-2xl p-5">
              {groups.length === 0 ? (
                <EmptyState>Add a group first, then assign employees to it.</EmptyState>
              ) : (
                <form action={assignMember} className="flex flex-wrap items-end gap-2">
                  <Field label="Employee">
                    <select name="employee_id" required className={control}>
                      <option value="">Select…</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Group">
                    <select name="group_id" required className={control}>
                      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Effective from">
                    <input name="effective_from" type="date" defaultValue={todayKey} required className={control} />
                  </Field>
                  <Button type="submit">Assign</Button>
                </form>
              )}
              <p className="mt-3 text-xs text-muted">
                Unassigned employees stay on the standard (no-rota) schedule.
              </p>
            </Card>
          </div>
        </div>
      )}
    </RoleShell>
  );
}
