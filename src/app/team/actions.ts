"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { insertLeaveEntitlement } from "@/lib/data/leaveEntitlement";
import { daysBetween, eachDay } from "@/lib/time/london";
import { friendlyDbError } from "@/lib/friendlyError";
import type { Weekday } from "@/types/models";

const ALL_WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/**
 * Add a new employee to the manager's team. Provisions an auth user (service
 * role) and creates the employee + an initial effective-dated schedule. The new
 * hire authenticates with their own login (spec §1). Manager/Admin only.
 */
export async function addEmployee(formData: FormData) {
  const { userId, employee: actor } = await requireRole("manager", "admin");

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const hours = Number(formData.get("contracted_hours_per_week"));
  const startDate = String(formData.get("employment_start_date") ?? "");
  const workingDays = ALL_WEEKDAYS.filter((d) => formData.get(`wd_${d}`) === "on");
  // Required, same as contracted hours — otherwise a form-added employee has no
  // leave allowance until someone notices (Phase 6 finding). FTE annual hours,
  // pro-rated at read time.
  const entitlementRaw = formData.get("annual_leave_entitlement_hours");
  const entitlementHours = Number(entitlementRaw);

  if (!name || !email || !password || !startDate || workingDays.length === 0 || !(hours >= 0)) {
    redirect("/team?error=" + encodeURIComponent("All fields are required (pick at least one working day)."));
  }
  if (entitlementRaw === null || String(entitlementRaw).trim() === "" || !(entitlementHours >= 0)) {
    redirect("/team?error=" + encodeURIComponent("Enter the annual leave entitlement (hours, 0 or more)."));
  }

  if (!actor.org_id) {
    redirect(
      "/team?error=" +
        encodeURIComponent(
          "Your account isn't linked to an organisation yet, so you can't add staff. Please contact your administrator.",
        ),
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: created, error: authErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (authErr || !created.user) {
    redirect("/team?error=" + encodeURIComponent(authErr?.message ?? "Could not create login."));
  }
  const newId = created.user.id;

  const { error: empErr } = await admin.from("employee").insert({
    id: newId,
    name,
    email,
    role: "employee",
    org_id: actor.org_id, // new hire joins the creating manager's org
    manager_id: userId,
    employment_start_date: startDate,
    active: true,
    // Provisioned with a temp password → force a change on first login.
    must_change_password: true,
  });
  if (empErr) {
    // Roll back the orphaned auth user so a retry with the same email works.
    await admin.auth.admin.deleteUser(newId);
    redirect(
      "/team?error=" +
        encodeURIComponent(friendlyDbError(empErr, "Couldn't add the employee. Please check the details and try again.")),
    );
  }

  await admin.from("employee_schedule").insert({
    employee_id: newId,
    effective_from: startDate,
    contracted_hours_per_week: hours,
    working_days: workingDays,
  });

  // Leave entitlement (same model as the CSV import). Roll back the whole hire
  // if it fails, so we never leave a form-added employee with no allowance.
  const { error: entErr } = await insertLeaveEntitlement(admin, newId, startDate, entitlementHours);
  if (entErr) {
    await admin.from("employee").delete().eq("id", newId); // cascades the schedule
    await admin.auth.admin.deleteUser(newId);
    redirect(
      "/team?error=" +
        encodeURIComponent(friendlyDbError(entErr, "Couldn't set the leave entitlement. Please try again.")),
    );
  }

  revalidatePath("/team");
  redirect("/team?ok=" + encodeURIComponent("Employee added."));
}

/**
 * Insert a new effective-dated schedule row (forward-only). Past days stay
 * locked to whatever schedule was in effect at the time (spec §1/§8).
 */
export async function updateSchedule(formData: FormData) {
  await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();

  const employeeId = String(formData.get("employee_id") ?? "");
  const effectiveFrom = String(formData.get("effective_from") ?? "");
  const hours = Number(formData.get("contracted_hours_per_week"));
  const workingDays = ALL_WEEKDAYS.filter((d) => formData.get(`wd_${d}`) === "on");

  if (!employeeId || !effectiveFrom || workingDays.length === 0 || !(hours >= 0)) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("Check the schedule fields."));
  }

  // Rota is group membership now (config-driven cutover, spec §7), managed by an
  // admin under /admin/rota — not a per-schedule anchor. The legacy
  // rota_anchor_saturday column is vestigial (see docs/ROTA-CUTOVER.md); we no
  // longer write it, so it defaults to null.
  const { error } = await supabase.from("employee_schedule").upsert(
    {
      employee_id: employeeId,
      effective_from: effectiveFrom,
      contracted_hours_per_week: hours,
      working_days: workingDays,
    },
    { onConflict: "employee_id,effective_from" },
  );
  if (error) redirect(`/team/${employeeId}?error=` + encodeURIComponent(error.message));

  revalidatePath(`/team/${employeeId}`);
  redirect(`/team/${employeeId}?ok=` + encodeURIComponent("Schedule updated (applies forward)."));
}

/** Set core-hours window and WTR opt-out (live-evaluated, not effective-dated). */
export async function updateEmployeeSettings(formData: FormData) {
  await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();

  const employeeId = String(formData.get("employee_id") ?? "");
  const coreStart = String(formData.get("core_hours_start") ?? "").trim();
  const coreEnd = String(formData.get("core_hours_end") ?? "").trim();
  const wtrOptedOut = formData.get("wtr_opted_out") === "on";

  // Core hours are both-or-neither (DB constraint).
  const bothOrNeither = Boolean(coreStart) === Boolean(coreEnd);
  if (!bothOrNeither) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("Set both core-hours times, or neither."));
  }

  const { error } = await supabase
    .from("employee")
    .update({
      core_hours_start: coreStart || null,
      core_hours_end: coreEnd || null,
      wtr_opted_out: wtrOptedOut,
    })
    .eq("id", employeeId);
  if (error) redirect(`/team/${employeeId}?error=` + encodeURIComponent(error.message));

  revalidatePath(`/team/${employeeId}`);
  redirect(`/team/${employeeId}?ok=` + encodeURIComponent("Settings updated."));
}

// Sanity limit on a single "log holiday" range so a fat-fingered end date can't
// spin up an unbounded insert. A range longer than this is almost certainly a
// mistake and is rejected rather than silently truncated.
const MAX_HOLIDAY_RANGE_DAYS = 60;

/**
 * Log holiday for an employee (excluded from those days' flexi calc). Accepts a
 * single day (`date`) or an inclusive range (`date`..`to_date`). Every calendar
 * day in the range is logged — including weekends/non-working days, which is
 * harmless because contractedMinutesForDay already returns 0 for them, and
 * matches how a manager thinks about "off from the 3rd to the 17th".
 */
export async function logHoliday(formData: FormData) {
  const { userId } = await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();

  const employeeId = String(formData.get("employee_id") ?? "");
  const date = String(formData.get("date") ?? "");
  const toDateRaw = String(formData.get("to_date") ?? "").trim();
  if (!employeeId || !date) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("Pick a date."));
  }

  // Single day unless a valid to_date is supplied.
  const toDate = toDateRaw || date;
  const span = daysBetween(date, toDate); // to_date - date, in whole days
  if (span < 0) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("End date must be on or after the start date."));
  }
  if (span + 1 > MAX_HOLIDAY_RANGE_DAYS) {
    redirect(
      `/team/${employeeId}?error=` +
        encodeURIComponent(`Range too long (max ${MAX_HOLIDAY_RANGE_DAYS} days). Log it in smaller blocks.`),
    );
  }

  // One row per calendar day in the inclusive range. onConflict keeps re-logging
  // an already-logged day a harmless no-op (not an error).
  const rows = eachDay(date, toDate).map((d) => ({
    employee_id: employeeId,
    date: d,
    logged_by: userId,
  }));

  const { error } = await supabase
    .from("holiday_entry")
    .upsert(rows, { onConflict: "employee_id,date" });
  if (error) redirect(`/team/${employeeId}?error=` + encodeURIComponent(error.message));

  revalidatePath(`/team/${employeeId}`);
  const msg = rows.length === 1 ? "Holiday logged." : `Holiday logged (${rows.length} days).`;
  redirect(`/team/${employeeId}?ok=` + encodeURIComponent(msg));
}
