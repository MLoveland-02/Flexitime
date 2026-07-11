import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Stat, Field, SectionLabel, control } from "@/components/ui";
import { WorkingDaysPicker } from "@/components/WorkingDaysPicker";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { computeMemberSummary } from "@/lib/data/teamSummary";
import { computeLeaveSummary } from "@/lib/data/leaveSummary";
import { londonDateKey } from "@/lib/time/london";
import { formatBalance, formatDateKey } from "@/lib/format";
import { logHoliday, updateEmployeeSettings, updateSchedule } from "../actions";

export default async function MemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee: currentUser } = await requireRole("manager", "admin");
  const { id } = await params;
  const { ok, error } = await searchParams;

  const supabase = await createSupabaseServerClient();
  const ctx = await loadEmployeeContext(supabase, id); // null if not accessible (RLS)
  if (!ctx) notFound();

  const todayKey = londonDateKey(new Date());
  const summary = await computeMemberSummary(supabase, id, todayKey);
  const leave = await computeLeaveSummary(supabase, id, todayKey);
  const latest = ctx.schedules[ctx.schedules.length - 1];
  const emp = ctx.employee;

  return (
    <RoleShell employee={currentUser}>
      <Link href="/team" className="text-sm font-medium text-brand hover:underline">← Team</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">{emp.name}</h1>
      <p className="text-sm text-muted">{emp.email} · started {formatDateKey(emp.employment_start_date)}</p>

      {ok ? <Alert tone="ok" className="mt-4 max-w-xl">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-xl">{error}</Alert> : null}

      {summary ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Balance (capped)"
            value={formatBalance(summary.cappedMinutes)}
            tone={summary.cappedMinutes > 0 ? "success" : summary.cappedMinutes < 0 ? "danger" : "default"}
          />
          <Stat label="True (uncapped)" value={formatBalance(summary.trueMinutes)} />
          <Stat label="WTR 17-wk avg" value={summary.wtrOptedOut ? "opted out" : `${summary.wtrAverageHours.toFixed(1)}h`} />
          <Stat
            label="Leave remaining"
            value={leave ? `${leave.remainingHours.toFixed(1)}h` : "—"}
            tone={leave && leave.remainingHours < 0 ? "danger" : "default"}
            hint={leave ? `of ${leave.entitlementHours.toFixed(1)}h · ${leave.usedHours.toFixed(1)}h taken` : "No entitlement set"}
          />
        </div>
      ) : null}

      {summary && (summary.coreBreachDays.length > 0 || summary.missedDays.length > 0) ? (
        <Alert tone="warn" className="mt-4">
          {summary.missedDays.length > 0 ? (
            <p>Missed clock-in on: {summary.missedDays.map(formatDateKey).join(", ")}.</p>
          ) : null}
          {summary.coreBreachDays.length > 0 ? (
            <p>Core-hours breach on: {summary.coreBreachDays.map(formatDateKey).join(", ")}.</p>
          ) : null}
        </Alert>
      ) : null}

      {/* Schedule — effective-dated, forward-only */}
      <div className="mt-8">
        <SectionLabel>Schedule <span className="font-normal text-muted">· applies forward only</span></SectionLabel>
        <Card className="mt-2 max-w-xl p-5">
          <form action={updateSchedule} className="grid gap-4">
            <input type="hidden" name="employee_id" value={id} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Effective from">
                <input name="effective_from" type="date" defaultValue={todayKey} required className={control} />
              </Field>
              <Field label="Contracted hours/week">
                <input name="contracted_hours_per_week" type="number" step="0.1" min="0" defaultValue={latest?.contracted_hours_per_week ?? 37} required className={control} />
              </Field>
            </div>
            <p className="text-xs text-muted">
              Rota is now managed by group under{" "}
              <Link href="/admin/rota" className="font-medium text-brand hover:underline">Rota pattern</Link> (admin).
            </p>
            <fieldset>
              <legend className="text-sm font-medium">Working days</legend>
              <div className="mt-2">
                <WorkingDaysPicker selected={latest?.working_days} />
              </div>
            </fieldset>
            <Button type="submit" className="justify-self-start">Save schedule</Button>
          </form>
        </Card>
      </div>

      {/* Core hours + WTR opt-out */}
      <div className="mt-8">
        <SectionLabel>Core hours &amp; WTR</SectionLabel>
        <Card className="mt-2 max-w-xl p-5">
          <form action={updateEmployeeSettings} className="grid gap-4">
            <input type="hidden" name="employee_id" value={id} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Core start" hint="blank = none">
                <input name="core_hours_start" type="time" defaultValue={emp.core_hours_start?.slice(0, 5) ?? ""} className={control} />
              </Field>
              <Field label="Core end">
                <input name="core_hours_end" type="time" defaultValue={emp.core_hours_end?.slice(0, 5) ?? ""} className={control} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="wtr_opted_out" defaultChecked={emp.wtr_opted_out} className="accent-brand" />
              Opted out of the WTR 48-hour limit (in writing)
            </label>
            <Button type="submit" className="justify-self-start">Save settings</Button>
          </form>
        </Card>
      </div>

      {/* Log holiday */}
      <div className="mt-8">
        <SectionLabel>Log holiday</SectionLabel>
        <Card className="mt-2 max-w-xl p-5">
          <form action={logHoliday} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="employee_id" value={id} />
            <Field label="From">
              <input name="date" type="date" required className={control} />
            </Field>
            <Field label="To" hint="blank = single day">
              <input name="to_date" type="date" className={control} />
            </Field>
            <Button type="submit">Log holiday</Button>
          </form>
          {ctx.holidays.size > 0 ? (
            <p className="mt-3 text-xs text-muted">
              Logged holidays: {[...ctx.holidays].sort().map(formatDateKey).join(", ")}
            </p>
          ) : null}
        </Card>
      </div>
    </RoleShell>
  );
}
