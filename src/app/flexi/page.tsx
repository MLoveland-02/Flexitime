import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { currentBalance } from "@/domain/balance/currentBalance";
import { londonDateKey } from "@/lib/time/london";
import { formatBalance, formatDateKey } from "@/lib/format";
import { bookFlexi } from "./actions";

const STATUS_TONE = { pending: "warn", approved: "success", rejected: "danger" } as const;

export default async function FlexiPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; date?: string }>;
}) {
  const { userId, employee } = await requireRole("employee", "manager", "admin");
  const supabase = await createSupabaseServerClient();
  const ctx = await loadEmployeeContext(supabase, userId);
  const { ok, error, date } = await searchParams;
  // A date can be prefilled from the calendar's "Book a flexi day" link.
  const prefillDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;

  const todayKey = londonDateKey(new Date());
  const balance = ctx ? currentBalance(ctx.calcInput, todayKey) : null;

  const requests = ctx
    ? [...ctx.bookings.entries()]
        .map(([date, b]) => ({ date, ...b }))
        .sort((a, b) => (a.date < b.date ? 1 : -1))
    : [];

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Book flexi"
        description="Requests are reviewed by your manager — you can submit even if your balance doesn't currently cover it."
      />

      {ok ? <Alert tone="ok" className="mt-4">Request submitted for review.</Alert> : null}
      {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

      <Card className="mt-4 p-5">
        <p className="text-sm text-muted">
          Current flexi balance:{" "}
          <span className="font-semibold text-fg">{balance ? formatBalance(balance.cappedMinutes) : "—"}</span>
        </p>
        <form action={bookFlexi} className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Date">
            <input id="date" name="date" type="date" required defaultValue={prefillDate} className={control} />
          </Field>
          <Field label="Hours">
            <input id="hours" name="hours" type="number" step="0.1" min="0.1" required placeholder="7.4 = full day" className={control} />
          </Field>
          <Button type="submit">Submit request</Button>
        </form>
      </Card>

      <div className="mt-8">
        <SectionLabel>Your bookings</SectionLabel>
        {requests.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No flexi bookings yet.</p>
        ) : (
          <Card className="mt-2 divide-y divide-hairline">
            {requests.map((r) => (
              <div key={r.date} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>
                  {formatDateKey(r.date)} · <span className="tabular-nums">{r.hoursRequested}h</span>
                </span>
                <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
              </div>
            ))}
          </Card>
        )}
      </div>
    </RoleShell>
  );
}
