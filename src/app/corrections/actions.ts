"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { notify } from "@/lib/data/audit";
import { londonWallToUtc } from "@/lib/time/london";

/**
 * Submit a correction request for an EXISTING time entry (distinct from a
 * backdated new entry). Proposed values are stored on the request; nothing is
 * applied until a manager approves (spec §4). Notifies the manager.
 */
export async function submitCorrection(formData: FormData) {
  const { userId, employee } = await requireUser();

  const timeEntryId = String(formData.get("time_entry_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const newIn = String(formData.get("new_clock_in") ?? "").trim();
  const newOut = String(formData.get("new_clock_out") ?? "").trim();
  const breakRaw = String(formData.get("break_minutes") ?? "").trim();

  const requested_change: Record<string, unknown> = {};
  if (newIn) requested_change.clock_in_at = londonWallToUtc(newIn).toISOString();
  if (newOut) requested_change.clock_out_at = londonWallToUtc(newOut).toISOString();
  if (breakRaw !== "") requested_change.break_minutes = Number(breakRaw);

  if (!timeEntryId || !reason || Object.keys(requested_change).length === 0) {
    redirect(
      "/corrections?error=" +
        encodeURIComponent("Pick an entry, propose at least one change, and give a reason."),
    );
  }

  const supabase = await createSupabaseServerClient();

  // Defence in depth (S4): only allow correcting one's OWN entry. RLS lets a
  // user read others' entries only within their access scope, so verify
  // ownership explicitly here rather than trusting the posted id.
  const { data: entry } = await supabase
    .from("time_entry")
    .select("id, employee_id")
    .eq("id", timeEntryId)
    .maybeSingle();
  if (!entry || entry.employee_id !== userId) {
    redirect("/corrections?error=" + encodeURIComponent("That entry isn't yours to correct."));
  }

  const { data: request } = await supabase
    .from("correction_request")
    .insert({
      employee_id: userId,
      time_entry_id: timeEntryId,
      requested_change,
      reason,
      status: "pending",
    })
    .select("id")
    .single();

  if (employee.manager_id && request) {
    await notify({
      recipientId: employee.manager_id,
      type: "new_correction_pending",
      message: `${employee.name} requested a correction to a time entry.`,
      relatedEntityType: "correction_request",
      relatedEntityId: request.id,
    });
  }

  revalidatePath("/corrections");
  redirect("/corrections?ok=1");
}
