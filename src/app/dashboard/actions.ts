"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { londonWallToUtc, daysBetween, londonDateKey } from "@/lib/time/london";

const MAX_BACKDATE_DAYS = 28;

/**
 * Clock in. No-op if an open session already exists — the UI only ever shows
 * one of Clock in / Clock out, so this is defence in depth against a double
 * submit (spec §1: no scenario where both/neither are shown).
 */
export async function clockIn() {
  const { userId } = await requireUser();
  const supabase = await createSupabaseServerClient();

  const { data: open } = await supabase
    .from("time_entry")
    .select("id")
    .eq("employee_id", userId)
    .is("clock_out_at", null)
    .maybeSingle();

  if (open) {
    revalidatePath("/dashboard");
    return;
  }

  const { error } = await supabase.from("time_entry").insert({
    employee_id: userId,
    clock_in_at: new Date().toISOString(),
  });
  // 23505 = unique_violation on one_open_session_per_employee: a concurrent
  // clock-in already opened a session. Treat as a no-op rather than an error.
  if (error && error.code !== "23505") {
    throw new Error(`Clock-in failed: ${error.message}`);
  }
  revalidatePath("/dashboard");
}

/**
 * Self-log a past (backdated) clock in/out directly — no manager approval, but
 * flagged `is_backdated` in the audit trail (spec §1). Limited to 28 days back;
 * anything older is rejected and routed to a manager correction. The DB trigger
 * enforces the 28-day limit too (defence in depth).
 */
export async function logBackdatedEntry(formData: FormData) {
  const { userId } = await requireUser();

  const date = String(formData.get("date") ?? "").trim();
  const inTime = String(formData.get("clock_in_time") ?? "").trim();
  const outTime = String(formData.get("clock_out_time") ?? "").trim();
  const breakMinutes = Number(formData.get("break_minutes") ?? 0) || 0;

  if (!date || !inTime || !outTime) {
    redirect("/backdate?error=" + encodeURIComponent("Enter date, clock-in and clock-out times."));
  }

  const clockIn = londonWallToUtc(`${date}T${inTime}`);
  const clockOut = londonWallToUtc(`${date}T${outTime}`);
  const now = new Date();

  if (clockOut <= clockIn) {
    redirect("/backdate?error=" + encodeURIComponent("Clock-out must be after clock-in."));
  }
  if (clockIn > now) {
    redirect("/backdate?error=" + encodeURIComponent("Backdated entries must be in the past."));
  }
  if (breakMinutes < 0) {
    redirect("/backdate?error=" + encodeURIComponent("Break minutes cannot be negative."));
  }
  // 28-day self-service window (older → manager correction instead).
  if (daysBetween(londonDateKey(clockIn), londonDateKey(now)) > MAX_BACKDATE_DAYS) {
    redirect(
      "/backdate?error=" +
        encodeURIComponent(
          "That date is more than 4 weeks ago — ask your manager to log it as a correction.",
        ),
    );
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("time_entry").insert({
    employee_id: userId,
    clock_in_at: clockIn.toISOString(),
    clock_out_at: clockOut.toISOString(),
    break_minutes: breakMinutes,
    is_backdated: true,
  });
  if (error) {
    redirect("/backdate?error=" + encodeURIComponent(error.message));
  }

  revalidatePath("/backdate");
  revalidatePath("/dashboard");
  redirect("/backdate?ok=1");
}

/** Clock out of the current open session. No-op if none is open. */
export async function clockOut() {
  const { userId } = await requireUser();
  const supabase = await createSupabaseServerClient();

  const { data: open } = await supabase
    .from("time_entry")
    .select("id")
    .eq("employee_id", userId)
    .is("clock_out_at", null)
    .maybeSingle();

  if (open) {
    await supabase
      .from("time_entry")
      .update({ clock_out_at: new Date().toISOString() })
      .eq("id", open.id);
  }
  revalidatePath("/dashboard");
}
