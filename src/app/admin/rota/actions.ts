"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import type { RotaCycleUnit } from "@/types/models";

// All rota-config writes are admin-only and org-scoped by RLS (0004 + 0005).
// The server client carries the admin's JWT, so the policies enforce that they
// can only touch their own org's pattern; we set org_id explicitly on inserts.

function back(msg: string, ok = true): never {
  redirect(`/admin/rota?${ok ? "ok" : "error"}=` + encodeURIComponent(msg));
}

/** Create the org's rota pattern (name, cycle length/unit, anchor date). */
export async function createPattern(formData: FormData) {
  const { employee: actor } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const name = String(formData.get("name") ?? "").trim();
  const cycleLength = Number(formData.get("cycle_length"));
  const cycleUnit = String(formData.get("cycle_unit") ?? "week") as RotaCycleUnit;
  const anchor = String(formData.get("cycle_anchor_date") ?? "").trim();

  if (!name || !(cycleLength >= 1) || !anchor || !["week", "day"].includes(cycleUnit)) {
    back("Enter a name, a cycle length ≥ 1, a unit, and an anchor date.", false);
  }

  const { error } = await supabase.from("rota_pattern").insert({
    org_id: actor.org_id,
    name,
    cycle_length: cycleLength,
    cycle_unit: cycleUnit,
    cycle_anchor_date: anchor,
    active: true,
  });
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back("Rota pattern created.");
}

/** Edit the pattern's basic fields / active flag. */
export async function updatePattern(formData: FormData) {
  await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const patternId = String(formData.get("pattern_id") ?? "");
  const cycleLength = Number(formData.get("cycle_length"));
  const anchor = String(formData.get("cycle_anchor_date") ?? "").trim();
  const active = formData.get("active") === "on";
  if (!patternId || !(cycleLength >= 1) || !anchor) back("Check the pattern fields.", false);

  const { error } = await supabase
    .from("rota_pattern")
    .update({ cycle_length: cycleLength, cycle_anchor_date: anchor, active })
    .eq("id", patternId);
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back("Rota pattern updated.");
}

/** Add a named group (a set of employees that take turns). */
export async function addGroup(formData: FormData) {
  const { employee: actor } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const name = String(formData.get("name") ?? "").trim();
  if (!name) back("Group needs a name.", false);

  const { error } = await supabase.from("rota_group").insert({ org_id: actor.org_id, name });
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back("Group added.");
}

/** Assign (or reassign) which group is on-duty at a cycle position. */
export async function setSlot(formData: FormData) {
  await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const patternId = String(formData.get("pattern_id") ?? "");
  const position = Number(formData.get("position"));
  const groupId = String(formData.get("group_id") ?? "");
  if (!patternId || !(position >= 0) || !groupId) back("Pick a group for the slot.", false);

  const { error } = await supabase
    .from("rota_pattern_slot")
    .upsert({ pattern_id: patternId, position, group_id: groupId }, { onConflict: "pattern_id,position" });
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back(`Slot ${position} assigned.`);
}

/** Add/replace an effect: what the on-duty group's day looks like at an offset. */
export async function setEffect(formData: FormData) {
  await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const patternId = String(formData.get("pattern_id") ?? "");
  const dayOffset = Number(formData.get("day_offset"));
  const kind = String(formData.get("kind") ?? "").trim();
  const fraction = Number(formData.get("fraction_of_standard"));
  if (!patternId || !(dayOffset >= 0) || !kind || !(fraction >= 0)) {
    back("Effect needs an offset ≥ 0, a label, and a fraction ≥ 0.", false);
  }

  const { error } = await supabase
    .from("rota_slot_effect")
    .upsert(
      { pattern_id: patternId, day_offset: dayOffset, kind, fraction_of_standard: fraction },
      { onConflict: "pattern_id,day_offset" },
    );
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back(`Effect at day ${dayOffset} saved.`);
}

/** Remove an effect row. */
export async function deleteEffect(formData: FormData) {
  await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const id = String(formData.get("effect_id") ?? "");
  if (id) await supabase.from("rota_slot_effect").delete().eq("id", id);
  revalidatePath("/admin/rota");
  back("Effect removed.");
}

/** Assign an employee to a group from a date (effective-dated, forward-only). */
export async function assignMember(formData: FormData) {
  const { employee: actor } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();

  const groupId = String(formData.get("group_id") ?? "");
  const employeeId = String(formData.get("employee_id") ?? "");
  const effectiveFrom = String(formData.get("effective_from") ?? "").trim();
  if (!groupId || !employeeId || !effectiveFrom) back("Pick an employee, a group and a start date.", false);

  // F2 defence in depth: both the target employee and group must belong to the
  // admin's own org. RLS (rota_member_write, 0009) also enforces this, but fail
  // with a friendly error rather than a raw RLS rejection. The reads below are
  // themselves org-scoped by RLS, so a cross-org id simply returns null.
  const [{ data: emp }, { data: grp }] = await Promise.all([
    supabase.from("employee").select("org_id").eq("id", employeeId).maybeSingle(),
    supabase.from("rota_group").select("org_id").eq("id", groupId).maybeSingle(),
  ]);
  if (!emp || emp.org_id !== actor.org_id || !grp || grp.org_id !== actor.org_id) {
    back("That employee or group isn't in your organisation.", false);
  }

  const { error } = await supabase
    .from("rota_group_member")
    .upsert(
      { group_id: groupId, employee_id: employeeId, effective_from: effectiveFrom },
      { onConflict: "group_id,employee_id,effective_from" },
    );
  if (error) back(error.message, false);

  revalidatePath("/admin/rota");
  back("Employee assigned to group (applies forward).");
}
