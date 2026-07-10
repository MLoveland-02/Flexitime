import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { addDays, londonDateKey, startOfLondonDayUTC } from "@/lib/time/london";
import { submitCorrection } from "./actions";

const STATUS_TONE = { pending: "warn", approved: "success", rejected: "danger" } as const;

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function CorrectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { userId, employee } = await requireRole("employee", "manager", "admin");
  const supabase = await createSupabaseServerClient();
  const { ok, error } = await searchParams;

  const todayKey = londonDateKey(new Date());
  const sinceUtc = startOfLondonDayUTC(addDays(todayKey, -28)).toISOString();

  const [{ data: entries }, { data: requests }] = await Promise.all([
    supabase
      .from("time_entry")
      .select("id, clock_in_at, clock_out_at, break_minutes")
      .eq("employee_id", userId)
      .gte("clock_in_at", sinceUtc)
      .order("clock_in_at", { ascending: false }),
    supabase
      .from("correction_request")
      .select("id, time_entry_id, requested_change, reason, status, created_at")
      .eq("employee_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Corrections"
        description="Request a change to an existing time entry (last 4 weeks). A manager reviews it before anything changes."
      />
      <p className="mt-2 max-w-2xl text-sm text-muted">
        For a completely missing entry, use{" "}
        <Link href="/backdate" className="font-medium text-brand underline">backdated logging</Link> instead.
      </p>

      {ok ? <Alert tone="ok" className="mt-4 max-w-xl">Correction request submitted.</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-xl">{error}</Alert> : null}

      <Card className="mt-4 max-w-xl p-5">
        <form action={submitCorrection} className="grid gap-4">
          <Field label="Entry to correct">
            <select name="time_entry_id" required className={control}>
              <option value="">Select an entry…</option>
              {(entries ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {fmt(e.clock_in_at)} → {fmt(e.clock_out_at)} (break {e.break_minutes}m)
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="New clock-in" hint="blank = keep">
              <input name="new_clock_in" type="datetime-local" className={control} />
            </Field>
            <Field label="New clock-out" hint="blank = keep">
              <input name="new_clock_out" type="datetime-local" className={control} />
            </Field>
            <Field label="Break minutes">
              <input name="break_minutes" type="number" min="0" placeholder="unchanged" className={control} />
            </Field>
          </div>
          <Field label="Reason" hint="required">
            <textarea name="reason" required rows={2} className={control} />
          </Field>
          <Button type="submit" className="justify-self-start">Submit correction request</Button>
        </form>
      </Card>

      <div className="mt-8">
        <SectionLabel>Your requests</SectionLabel>
        {(requests ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">No correction requests yet.</p>
        ) : (
          <Card className="mt-2 divide-y divide-hairline">
            {(requests ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                <span className="text-fg">{r.reason}</span>
                <Badge tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE]}>{r.status}</Badge>
              </div>
            ))}
          </Card>
        )}
      </div>
    </RoleShell>
  );
}
