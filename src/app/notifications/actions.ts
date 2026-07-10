"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";

export async function markAllRead() {
  const { userId } = await requireUser();
  const supabase = await createSupabaseServerClient();
  await supabase
    .from("notification")
    .update({ read: true })
    .eq("recipient_id", userId)
    .eq("read", false);
  revalidatePath("/notifications");
}
