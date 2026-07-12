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
  const { userId, employee } = await requireRole("admin");
  const content = String(formData.get("content") ?? "").trim();
  const effectiveFromRaw = String(formData.get("effective_from") ?? "").trim();

  if (!content) {
    redirect("/admin/privacy?error=" + encodeURIComponent("Content is required."));
  }
  // An admin always belongs to an org (only a platform superadmin is org-less,
  // and superadmins don't reach this admin-gated action). Guard for the type.
  const orgId = employee.org_id;
  if (!orgId) {
    redirect("/admin/privacy?error=" + encodeURIComponent("No organisation on your account."));
  }

  // F12: validate the date before calling toISOString() — an unparseable value
  // (e.g. a malformed datetime-local string) otherwise throws a raw RangeError
  // /500 instead of a friendly validation error.
  let effectiveFrom: string;
  if (effectiveFromRaw) {
    const parsed = new Date(effectiveFromRaw);
    if (Number.isNaN(parsed.getTime())) {
      redirect("/admin/privacy?error=" + encodeURIComponent("Enter a valid effective-from date."));
    }
    effectiveFrom = parsed.toISOString();
  } else {
    effectiveFrom = new Date().toISOString();
  }

  const supabase = await createSupabaseServerClient();
  // F5: version_number is unique PER ORG now — compute the next number within
  // this admin's own organisation, and stamp the row with that org_id.
  const { data: latest } = await supabase
    .from("privacy_notice_version")
    .select("version_number")
    .eq("org_id", orgId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextVersion = (latest?.version_number ?? 0) + 1;

  const { error } = await supabase.from("privacy_notice_version").insert({
    org_id: orgId,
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
