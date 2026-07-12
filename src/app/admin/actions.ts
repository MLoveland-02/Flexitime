"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { writeAudit } from "@/lib/data/audit";
import { friendlyDbError } from "@/lib/friendlyError";
import type { UserRole, Weekday } from "@/types/models";

const ALL_WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const ROLES: UserRole[] = ["employee", "manager", "admin"];

function back(msg: string, ok = true) {
  redirect(`/admin?${ok ? "ok" : "error"}=` + encodeURIComponent(msg));
}

/** Reassign an employee to a different manager (company-wide). Audited. */
export async function reassignManager(formData: FormData) {
  const { userId, employee: actor } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const employeeId = String(formData.get("employee_id") ?? "");
  const managerId = String(formData.get("manager_id") ?? "") || null;

  // F4: a manager must belong to the same org as the employee. Reject a
  // cross-org manager with a friendly error (also enforced by the 0009 trigger).
  if (managerId) {
    const { data: mgr } = await supabase
      .from("employee").select("org_id").eq("id", managerId).maybeSingle();
    if (!mgr || mgr.org_id !== actor.org_id) {
      back("That manager isn't in your organisation.", false);
    }
  }

  const { data: before } = await supabase.from("employee").select("manager_id").eq("id", employeeId).single();
  const { error } = await supabase.from("employee").update({ manager_id: managerId }).eq("id", employeeId);
  if (error) back(error.message, false);

  await writeAudit({
    actorId: userId, action: "manager_reassigned", targetType: "employee", targetId: employeeId,
    oldValue: { manager_id: before?.manager_id ?? null }, newValue: { manager_id: managerId },
  });
  revalidatePath("/admin");
  back("Manager reassigned.");
}

/** Change an employee's role. Audited. */
export async function changeRole(formData: FormData) {
  const { userId } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const employeeId = String(formData.get("employee_id") ?? "");
  const role = String(formData.get("role") ?? "") as UserRole;
  if (!ROLES.includes(role)) back("Invalid role.", false);

  const { data: before } = await supabase.from("employee").select("role").eq("id", employeeId).single();
  const { error } = await supabase.from("employee").update({ role }).eq("id", employeeId);
  if (error) back(error.message, false);

  await writeAudit({
    actorId: userId, action: "role_changed", targetType: "employee", targetId: employeeId,
    oldValue: { role: before?.role }, newValue: { role },
  });
  revalidatePath("/admin");
  back("Role updated.");
}

/**
 * Mark an employee as a leaver (sets employment_end_date → balance freezes) or
 * clear it to reactivate. Also toggles the `active` flag. Audited.
 */
export async function setLeaver(formData: FormData) {
  const { userId } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const employeeId = String(formData.get("employee_id") ?? "");
  const endDate = String(formData.get("employment_end_date") ?? "").trim() || null;

  const { data: before } = await supabase
    .from("employee").select("employment_end_date, active").eq("id", employeeId).single();
  const { error } = await supabase
    .from("employee")
    .update({ employment_end_date: endDate, active: endDate === null })
    .eq("id", employeeId);
  if (error) back(error.message, false);

  await writeAudit({
    actorId: userId, action: endDate ? "employee_offboarded" : "employee_reactivated",
    targetType: "employee", targetId: employeeId,
    oldValue: before, newValue: { employment_end_date: endDate, active: endDate === null },
  });
  revalidatePath("/admin");
  back(endDate ? "Leaver date set (balance frozen)." : "Employee reactivated.");
}

/** Company-wide add employee: pick manager + role. Provisions an auth login. */
export async function addEmployeeAdmin(formData: FormData) {
  const { employee: actor } = await requireRole("admin");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "employee") as UserRole;
  const managerId = String(formData.get("manager_id") ?? "") || null;
  const hours = Number(formData.get("contracted_hours_per_week"));
  const startDate = String(formData.get("employment_start_date") ?? "");
  const workingDays = ALL_WEEKDAYS.filter((d) => formData.get(`wd_${d}`) === "on");

  if (!name || !email || !password || !startDate || workingDays.length === 0 || !(hours >= 0) || !ROLES.includes(role)) {
    back("All fields are required (pick at least one working day).", false);
  }

  const admin = createSupabaseAdminClient();

  // The new hire joins the acting admin's org. If the admin's own account has no
  // org linked (a setup edge case), fall back to the chosen manager's org so the
  // common "pick a manager" path still works; otherwise fail with a clear message
  // BEFORE creating an auth login (so we don't orphan one).
  let orgId = actor.org_id;
  if (!orgId && managerId) {
    const { data: mgr } = await admin.from("employee").select("org_id").eq("id", managerId).single();
    orgId = mgr?.org_id ?? null;
  }
  if (!orgId) {
    back(
      "This employee can't be linked to an organisation. Pick a manager who belongs to one, or contact your administrator.",
      false,
    );
  }

  // F4: the chosen manager must be in the same org as the new employee (the
  // 0009 trigger enforces this too — this gives a friendly error first).
  if (managerId) {
    const { data: mgr } = await admin.from("employee").select("org_id").eq("id", managerId).maybeSingle();
    if (!mgr || mgr.org_id !== orgId) {
      back("The chosen manager isn't in this organisation.", false);
    }
  }

  const { data: created, error: authErr } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
  });
  if (authErr || !created.user) back(authErr?.message ?? "Could not create login.", false);
  const newId = created!.user!.id;

  const { error: empErr } = await admin.from("employee").insert({
    id: newId, name, email, role, org_id: orgId, manager_id: managerId,
    employment_start_date: startDate, active: true,
    // Provisioned with a temp password → force a change on first login.
    must_change_password: true,
  });
  if (empErr) {
    await admin.auth.admin.deleteUser(newId);
    back(friendlyDbError(empErr, "Couldn't add the employee. Please check the details and try again."), false);
  }
  await admin.from("employee_schedule").insert({
    employee_id: newId, effective_from: startDate,
    contracted_hours_per_week: hours, working_days: workingDays,
  });

  revalidatePath("/admin");
  back("Employee added.");
}
