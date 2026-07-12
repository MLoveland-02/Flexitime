"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { notify, writeAudit } from "@/lib/data/audit";
import { pickAllowedChange } from "@/domain/corrections/requestedChange";

// ---- Corrections -----------------------------------------------------------

/**
 * Approve a correction request: apply the proposed change to the existing time
 * entry, mark the request approved, write an audit entry (old→new + reason),
 * and notify the employee. This is the only path that edits a saved entry, so
 * the audit trail is mandatory (spec §2.6).
 */
export async function approveCorrection(formData: FormData) {
  const { userId } = await requireRole("manager", "admin");
  const id = String(formData.get("id") ?? "");
  const supabase = await createSupabaseServerClient();

  const { data: req } = await supabase
    .from("correction_request")
    .select("id, employee_id, time_entry_id, requested_change, reason, status")
    .eq("id", id)
    .single();
  if (!req || req.status !== "pending") {
    revalidatePath("/approvals");
    return;
  }

  if (req.time_entry_id) {
    const { data: oldEntry } = await supabase
      .from("time_entry")
      .select("id, employee_id, clock_in_at, clock_out_at, break_minutes, entry_type")
      .eq("id", req.time_entry_id)
      .single();

    // S4 guard: the targeted entry must belong to the requesting employee.
    // Prevents a request from editing someone else's entry on approval.
    if (!oldEntry || oldEntry.employee_id !== req.employee_id) {
      redirectInvalid();
    }

    // F3: only apply whitelisted fields. requested_change is free-form JSONB;
    // a crafted request (inserted directly, not via the UI) could otherwise
    // mass-assign columns like employee_id onto the entry on approval.
    const patch = pickAllowedChange(req.requested_change);

    const { data: updated } = await supabase
      .from("time_entry")
      .update({ ...patch, entry_type: "manual_correction" })
      .eq("id", req.time_entry_id)
      .select("id, clock_in_at, clock_out_at, break_minutes, entry_type")
      .single();

    await writeAudit({
      actorId: userId,
      action: "correction_approved",
      targetType: "time_entry",
      targetId: req.time_entry_id,
      oldValue: oldEntry,
      newValue: updated,
      reason: req.reason,
    });
  }

  await supabase
    .from("correction_request")
    .update({ status: "approved", reviewed_by: userId, reviewed_at: new Date().toISOString() })
    .eq("id", id);

  await notify({
    recipientId: req.employee_id,
    type: "correction_approved",
    message: "Your correction request was approved.",
    relatedEntityType: "correction_request",
    relatedEntityId: id,
  });

  revalidatePath("/approvals");
}

function redirectInvalid(): never {
  throw new Error("Correction request targets an entry that is not the requester's own.");
}

export async function rejectCorrection(formData: FormData) {
  const { userId } = await requireRole("manager", "admin");
  const id = String(formData.get("id") ?? "");
  const supabase = await createSupabaseServerClient();

  const { data: req } = await supabase
    .from("correction_request")
    .select("id, employee_id, reason, status")
    .eq("id", id)
    .single();
  if (!req || req.status !== "pending") {
    revalidatePath("/approvals");
    return;
  }

  await supabase
    .from("correction_request")
    .update({ status: "rejected", reviewed_by: userId, reviewed_at: new Date().toISOString() })
    .eq("id", id);

  await writeAudit({
    actorId: userId,
    action: "correction_rejected",
    targetType: "correction_request",
    targetId: id,
    newValue: { status: "rejected" },
    reason: req.reason,
  });

  await notify({
    recipientId: req.employee_id,
    type: "correction_rejected",
    message: "Your correction request was rejected.",
    relatedEntityType: "correction_request",
    relatedEntityId: id,
  });

  revalidatePath("/approvals");
}

// ---- Flexi bookings --------------------------------------------------------

async function decideBooking(id: string, approve: boolean) {
  const { userId } = await requireRole("manager", "admin");
  const supabase = await createSupabaseServerClient();

  const { data: booking } = await supabase
    .from("flexi_booking")
    .select("id, employee_id, date, hours_requested, status")
    .eq("id", id)
    .single();
  if (!booking || booking.status !== "pending") {
    revalidatePath("/approvals");
    return;
  }

  const status = approve ? "approved" : "rejected";
  await supabase
    .from("flexi_booking")
    .update({ status, reviewed_by: userId, reviewed_at: new Date().toISOString() })
    .eq("id", id);

  await writeAudit({
    actorId: userId,
    action: approve ? "booking_approved" : "booking_rejected",
    targetType: "flexi_booking",
    targetId: id,
    oldValue: { status: "pending" },
    newValue: { status, date: booking.date, hours_requested: booking.hours_requested },
  });

  await notify({
    recipientId: booking.employee_id,
    type: approve ? "booking_approved" : "booking_rejected",
    message: `Your flexi booking on ${booking.date} was ${status}.`,
    relatedEntityType: "flexi_booking",
    relatedEntityId: id,
  });

  revalidatePath("/approvals");
}

export async function approveBooking(formData: FormData) {
  await decideBooking(String(formData.get("id") ?? ""), true);
}

export async function rejectBooking(formData: FormData) {
  await decideBooking(String(formData.get("id") ?? ""), false);
}
