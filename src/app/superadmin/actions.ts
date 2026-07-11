"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { writeAudit } from "@/lib/data/audit";

function back(msg: string, ok = true): never {
  redirect(`/superadmin?${ok ? "ok" : "error"}=` + encodeURIComponent(msg));
}

/**
 * Create an organization and invite its first admin. Platform-superadmin only.
 *
 * The admin is provisioned through Supabase's own invite flow
 * (admin.inviteUserByEmail): they get an email to set their own password
 * directly, so the forced-change flow (Section 4) does not apply here. The new
 * org starts with no rota pattern (everyone standard) and no schedule/entitlement
 * for the admin — they set those up for themselves and their team.
 *
 * Billing, public signup, plan tiers and per-org branding are intentionally out
 * of scope (Option A) — this only removes the developer as an onboarding
 * bottleneck.
 */
export async function createOrganization(formData: FormData) {
  const { userId } = await requireRole("superadmin");

  const name = String(formData.get("name") ?? "").trim();
  const adminEmail = String(formData.get("admin_email") ?? "").trim().toLowerCase();
  const adminName = String(formData.get("admin_name") ?? "").trim() || adminEmail.split("@")[0];
  const startMonth = Number(formData.get("leave_year_start_month"));
  const startDay = Number(formData.get("leave_year_start_day"));

  if (!name || !adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    back("Enter an org name and a valid admin email.", false);
  }
  if (!(startMonth >= 1 && startMonth <= 12) || !(startDay >= 1 && startDay <= 31)) {
    back("Leave-year start must be a valid month (1–12) and day (1–31).", false);
  }

  const admin = createSupabaseAdminClient();

  // 1. Organization row (with the leave-year convention).
  const { data: org, error: orgErr } = await admin
    .from("organization")
    .insert({ name, leave_year_start_month: startMonth, leave_year_start_day: startDay })
    .select("id")
    .single();
  if (orgErr || !org) back(orgErr?.message ?? "Could not create the organization.", false);

  // 2. Invite the first admin (Supabase sends the set-password email).
  const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(adminEmail);
  if (inviteErr || !invited?.user) {
    await admin.from("organization").delete().eq("id", org.id); // roll back the dangling org
    back(inviteErr?.message ?? "Could not invite the admin.", false);
  }

  // 3. Employee row for the invited admin — role=admin, in the new org, no
  //    schedule/entitlement yet (they configure those themselves).
  const { error: empErr } = await admin.from("employee").insert({
    id: invited.user.id,
    name: adminName,
    email: adminEmail,
    role: "admin",
    org_id: org.id,
    employment_start_date: new Date().toISOString().slice(0, 10),
    active: true,
    must_change_password: false, // set their own via the invite link
  });
  if (empErr) {
    await admin.auth.admin.deleteUser(invited.user.id);
    await admin.from("organization").delete().eq("id", org.id);
    back(empErr.message, false);
  }

  await writeAudit({
    actorId: userId,
    action: "organization_created",
    targetType: "organization",
    targetId: org.id,
    newValue: { name, admin_email: adminEmail },
    reason: "superadmin onboarding",
  });

  revalidatePath("/superadmin");
  back(`Organization "${name}" created and ${adminEmail} invited as admin.`);
}
