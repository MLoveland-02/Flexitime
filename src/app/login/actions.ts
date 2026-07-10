"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { homePathForRole } from "@/lib/auth/session";
import type { UserRole } from "@/types/models";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    redirect(`/login?error=${encodeURIComponent("Invalid email or password.")}`);
  }

  // Route to the correct dashboard for the signed-in user's role.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: UserRole = "employee";
  if (user) {
    const { data } = await supabase
      .from("employee")
      .select("role")
      .eq("id", user.id)
      .single();
    if (data?.role) role = data.role as UserRole;
  }

  redirect(homePathForRole(role));
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
