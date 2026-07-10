"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { londonDateKey } from "@/lib/time/london";

/**
 * Submit a future flexi booking (full or partial day) as a REQUEST.
 * Deliberately NO balance check — it is submitted regardless of whether the
 * employee currently has enough flexi; the manager sees the balance and decides
 * (spec §1/§4). Notifies the employee's manager for review.
 */
export async function bookFlexi(formData: FormData) {
  const { userId, employee } = await requireUser();
  const date = String(formData.get("date") ?? "");
  const hours = Number(formData.get("hours"));

  if (!date || !Number.isFinite(hours) || hours <= 0) {
    redirect("/flexi?error=" + encodeURIComponent("Enter a valid date and hours."));
  }
  if (date <= londonDateKey(new Date())) {
    redirect("/flexi?error=" + encodeURIComponent("Flexi bookings must be for a future date."));
  }

  const supabase = await createSupabaseServerClient();
  const { data: booking } = await supabase
    .from("flexi_booking")
    .insert({ employee_id: userId, date, hours_requested: hours, status: "pending" })
    .select("id")
    .single();

  if (employee.manager_id && booking) {
    await supabase.from("notification").insert({
      recipient_id: employee.manager_id,
      type: "new_booking_pending",
      related_entity_type: "flexi_booking",
      related_entity_id: booking.id,
      message: `${employee.name} requested ${hours}h flexi on ${date}.`,
    });
  }

  revalidatePath("/flexi");
  redirect("/flexi?ok=1");
}
