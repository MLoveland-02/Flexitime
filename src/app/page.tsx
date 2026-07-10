import { redirect } from "next/navigation";
import { requireUser, homePathForRole } from "@/lib/auth/session";

/** Root routes each user to their role's home dashboard. */
export default async function Home() {
  const { employee } = await requireUser();
  redirect(homePathForRole(employee.role));
}
