"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import type { Weekday } from "@/types/models";

const ALL_WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/**
 * Add a new employee to the manager's team. Provisions an auth user (service
 * role) and creates the employee + an initial effective-dated schedule. The new
 * hire authenticates with their own login (spec §1). Manager/Admin only.
 */
export async function addEmployee(formData: FormData) {
  const { userId } = await requireRole("manager", "admin");

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const hours = Number(formData.get("contracted_hours_per_week"));
  const startDate = String(formData.get("employment_start_date") ?? "");
  const workingDays = ALL_WEEKDAYS.filter((d) => formData.get(`wd_${d}`) === "on");

  if (!name || !email || !password || !startDate || workingDays.length === 0 || !(hours >= 0)) {
    redirect("/team?error=" + encodeURIComponent("All fields are required (pick at least one working day)."));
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
    manager_id: userId,
    employment_start_date: startDate,
    active: true,
  });
  if (empErr) {
    // Roll back the orphaned auth user so a retry with the same email works.
    await admin.auth.admin.deleteUser(newId);
    redirect("/team?error=" + encodeURIComponent(empErr.message));
  }

  await admin.from("employee_schedule").insert({
    employee_id: newId,
    effective_from: startDate,
    contracted_hours_per_week: hours,
    working_days: workingDays,
  });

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
  const rotaAnchorRaw = String(formData.get("rota_anchor_saturday") ?? "").trim();

  if (!employeeId || !effectiveFrom || workingDays.length === 0 || !(hours >= 0)) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("Check the schedule fields."));
  }

  const { error } = await supabase.from("employee_schedule").upsert(
    {
      employee_id: employeeId,
      effective_from: effectiveFrom,
      contracted_hours_per_week: hours,
      working_days: workingDays,
      rota_anchor_saturday: rotaAnchorRaw || null,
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

/** Log a holiday day for an employee (excluded from that day's flexi calc). */
export async function logHoliday(formData: FormData) {
  const { userId } = await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();

  const employeeId = String(formData.get("employee_id") ?? "");
  const date = String(formData.get("date") ?? "");
  if (!employeeId || !date) {
    redirect(`/team/${employeeId}?error=` + encodeURIComponent("Pick a date."));
  }

  const { error } = await supabase
    .from("holiday_entry")
    .upsert({ employee_id: employeeId, date, logged_by: userId }, { onConflict: "employee_id,date" });
  if (error) redirect(`/team/${employeeId}?error=` + encodeURIComponent(error.message));

  revalidatePath(`/team/${employeeId}`);
  redirect(`/team/${employeeId}?ok=` + encodeURIComponent("Holiday logged."));
}
