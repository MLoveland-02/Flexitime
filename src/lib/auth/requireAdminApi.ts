import { getCurrentUser } from "./session";

/**
 * Role guard for Route Handlers (exports). Route handlers can't use the
 * redirect() flow cleanly, so this returns the admin's user on success or a
 * Response (403/401) to return directly.
 */
export async function requireAdminApi(): Promise<
  { ok: true; userId: string } | { ok: false; response: Response }
> {
  const current = await getCurrentUser();
  if (!current) {
    return { ok: false, response: new Response("Unauthorized", { status: 401 }) };
  }
  if (current.employee.role !== "admin") {
    return { ok: false, response: new Response("Forbidden — admin only", { status: 403 }) };
  }
  return { ok: true, userId: current.userId };
}
