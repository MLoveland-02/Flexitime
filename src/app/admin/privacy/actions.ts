"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { writeAudit } from "@/lib/data/audit";

/**
 * Publish a new privacy-notice version (spec §2.1 / §4). Versions are immutable
 * and never overwritten, so the live text at any past date is always provable.
 * The new version_number is one greater than the current maximum.
 */
export async function publishPrivacyNotice(formData: FormData) {
  const { userId } = await requireRole("admin");
  const content = String(formData.get("content") ?? "").trim();
  const effectiveFromRaw = String(formData.get("effective_from") ?? "").trim();

  if (!content) {
    redirect("/admin/privacy?error=" + encodeURIComponent("Content is required."));
  }
  const effectiveFrom = effectiveFromRaw
    ? new Date(effectiveFromRaw).toISOString()
    : new Date().toISOString();

  const supabase = await createSupabaseServerClient();
  const { data: latest } = await supabase
    .from("privacy_notice_version")
    .select("version_number")
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextVersion = (latest?.version_number ?? 0) + 1;

  const { error } = await supabase.from("privacy_notice_version").insert({
    version_number: nextVersion,
    content,
    effective_from: effectiveFrom,
  });
  if (error) redirect("/admin/privacy?error=" + encodeURIComponent(error.message));

  await writeAudit({
    actorId: userId,
    action: "privacy_notice_published",
    targetType: "privacy_notice_version",
    targetId: null,
    newValue: { version_number: nextVersion, effective_from: effectiveFrom },
  });

  revalidatePath("/admin/privacy");
  revalidatePath("/privacy-notice");
  redirect("/admin/privacy?ok=" + encodeURIComponent(`Published version ${nextVersion}.`));
}
