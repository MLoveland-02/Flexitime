import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";
import { markAllRead } from "./actions";

export default async function NotificationsPage() {
  const { userId, employee } = await requireRole("employee", "manager", "admin");
  const supabase = await createSupabaseServerClient();

  const { data } = await supabase
    .from("notification")
    .select("id, type, message, read, created_at")
    .eq("recipient_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  const notifications = data ?? [];
  const unread = notifications.filter((n) => !n.read).length;

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Notifications"
        description={unread > 0 ? `${unread} unread` : "You're all caught up."}
        actions={
          unread > 0 ? (
            <form action={markAllRead}>
              <Button type="submit" variant="secondary" size="sm">Mark all read</Button>
            </form>
          ) : undefined
        }
      />

      {notifications.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No notifications.</p>
      ) : (
        <Card className="mt-6 divide-y divide-hairline">
          {notifications.map((n) => (
            <div key={n.id} className={cn("flex items-start gap-3 px-4 py-3 text-sm", !n.read && "bg-brand-weak/40")}>
              <span
                aria-label={n.read ? undefined : "unread"}
                className={cn("mt-1.5 h-2 w-2 flex-shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-brand")}
              />
              <div>
                <p className={n.read ? "text-muted" : "font-medium text-fg"}>{n.message}</p>
                <span className="text-xs text-muted">
                  {new Date(n.created_at).toLocaleString("en-GB", { timeZone: "Europe/London" })}
                </span>
              </div>
            </div>
          ))}
        </Card>
      )}
    </RoleShell>
  );
}
