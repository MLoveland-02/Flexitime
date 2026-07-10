import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Field, PageHeader, control } from "@/components/ui";
import { logBackdatedEntry } from "@/app/dashboard/actions";

// Self-service backdated clock in/out (spec §1): employees log a past entry
// directly (no approval), flagged is_backdated, limited to 4 weeks back.
export default async function BackdatePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("employee", "manager", "admin");
  const { ok, error } = await searchParams;

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Log a past entry"
        description="Forgot to clock in on a previous day? Record it directly — no approval needed — for dates up to 4 weeks ago."
      />

      <p className="mt-2 max-w-2xl text-sm text-muted">
        Older than 4 weeks? Ask your manager to log a correction. To change an entry that already
        exists, use <Link href="/corrections" className="font-medium text-brand underline">Corrections</Link> instead.
      </p>

      {ok ? <Alert tone="ok" className="mt-4 max-w-md">Backdated entry logged.</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-md">{error}</Alert> : null}

      <Card className="mt-4 max-w-md p-5">
        <form action={logBackdatedEntry} className="grid gap-4">
          <Field label="Date">
            <input name="date" type="date" required className={control} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Clock-in time">
              <input name="clock_in_time" type="time" required className={control} />
            </Field>
            <Field label="Clock-out time">
              <input name="clock_out_time" type="time" required className={control} />
            </Field>
          </div>
          <Field label="Break minutes" hint="optional">
            <input name="break_minutes" type="number" min="0" defaultValue="0" className={control} />
          </Field>
          <Button type="submit" className="justify-self-start">Log entry</Button>
        </form>
      </Card>
    </RoleShell>
  );
}
