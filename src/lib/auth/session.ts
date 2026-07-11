import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Employee, UserRole } from "@/types/models";

/**
 * Returns the authenticated auth user + their employee record, or null.
 * The employee record carries the role that drives dashboard routing and RLS.
 */
export async function getCurrentUser(): Promise<{
  userId: string;
  employee: Employee;
} | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: employee } = await supabase
    .from("employee")
    .select("*")
    .eq("id", user.id)
    .single();

  if (!employee) return null;
  return { userId: user.id, employee: employee as Employee };
}

/** Redirects to /login if unauthenticated; returns the current user otherwise. */
export async function requireUser() {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  return current;
}

/**
 * Requires one of the given roles. Admin implicitly satisfies manager-level
 * requirements (Admin/HR sits above Manager — spec Section 3).
 */
export async function requireRole(...allowed: UserRole[]) {
  const current = await requireUser();
  const role = current.employee.role;
  const satisfied =
    allowed.includes(role) ||
    (role === "admin" && allowed.includes("manager"));
  if (!satisfied) redirect("/");
  return current;
}

/** The dashboard home path for a given role. */
export function homePathForRole(role: UserRole): string {
  switch (role) {
    case "superadmin":
      return "/superadmin";
    case "admin":
      return "/admin";
    case "manager":
      return "/team";
    default:
      return "/dashboard";
  }
}
