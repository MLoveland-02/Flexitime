"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireUser, homePathForRole } from "@/lib/auth/session";

const MIN_PASSWORD_LENGTH = 8;

function fail(msg: string): never {
  redirect(`/change-password?error=` + encodeURIComponent(msg));
}

/**
 * Set a new password for the current user, clear the forced-change flag, and
 * route them on to their dashboard. Called only from /change-password, which is
 * the sole route reachable while must_change_password is true (see middleware).
 *
 * Strength policy is deliberately minimal (spec: length + not-identical-to-old):
 * 8+ characters, both fields must match, and it must differ from the temporary
 * password the user was given.
 */
export async function changePassword(formData: FormData) {
  // Opt out of the F8 forced-change guard — this is the one action that must run
  // WHILE must_change_password is still set, so the user can clear it.
  const { userId, employee } = await requireUser({ allowPasswordChange: true });

  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < MIN_PASSWORD_LENGTH) {
    fail(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password !== confirm) {
    fail("The two passwords do not match.");
  }

  const supabase = await createSupabaseServerClient();

  // "Not identical to old": the only way to know the current password (it is not
  // stored anywhere in our DB) is to test-authenticate with it. A successful
  // sign-in means the new password equals the current one — reject. A failed one
  // leaves the existing session untouched.
  const { error: sameErr } = await supabase.auth.signInWithPassword({
    email: employee.email,
    password,
  });
  if (!sameErr) {
    fail("Choose a password different from your temporary one.");
  }

  const { error: updateErr } = await supabase.auth.updateUser({ password });
  if (updateErr) {
    fail(updateErr.message);
  }

  // Clear the flag with the service role: RLS does not let an ordinary employee
  // update their own employee row (only admins/their manager can).
  const admin = createSupabaseAdminClient();
  const { error: flagErr } = await admin
    .from("employee")
    .update({ must_change_password: false })
    .eq("id", userId);
  if (flagErr) {
    fail(flagErr.message);
  }

  redirect(homePathForRole(employee.role));
}
