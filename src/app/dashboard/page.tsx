import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { ClockButton } from "@/components/ClockButton";
import { Card, Stat, PageHeader, Badge } from "@/components/ui";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { computeLeaveSummary } from "@/lib/data/leaveSummary";
import { currentBalance } from "@/domain/balance/currentBalance";
import { CREDIT_CAP_MINUTES } from "@/domain/balance/types";
import { detectMissedClock } from "@/domain/flags/missedClock";
import { hasOpenSession, openSession } from "@/domain/time/clockState";
import { londonDateKey } from "@/lib/time/london";
import { formatBalance, formatDateKey, formatMinutes } from "@/lib/format";

export default async function EmployeeDashboard() {
  const { userId, employee } = await requireRole("employee", "manager", "admin");
  const supabase = await createSupabaseServerClient();
  const ctx = await loadEmployeeContext(supabase, userId);

  const todayKey = londonDateKey(new Date());
  const leave = await computeLeaveSummary(supabase, userId, todayKey);
  const clockedIn = ctx ? hasOpenSession(ctx.entries) : false;
  const open = ctx ? openSession(ctx.entries) : null;
  const balance = ctx ? currentBalance(ctx.calcInput, todayKey) : null;
  const todayMinutes = ctx?.workedByDay.get(todayKey) ?? 0;

  const missed = ctx
    ? detectMissedClock({
        todayKey,
        entries: ctx.entries,
        schedules: ctx.schedules,
        holidays: ctx.holidays,
        fullDayFlexi: ctx.fullDayFlexi,
        employmentStart: ctx.calcInput.employmentStart,
        employmentEnd: ctx.calcInput.employmentEnd,
        rota: ctx.rota,
      })
    : { openFromPriorDay: false, missingDays: [] };

  const openSince = open
    ? new Date(open.clock_in_at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })
    : null;

  const hasWarning = missed.openFromPriorDay || missed.missingDays.length > 0;
  const cappedClipped = balance ? balance.trueMinutes !== balance.cappedMinutes : false;
  const balanceMinutes = balance?.cappedMinutes ?? 0;
  const overCap = balanceMinutes > CREDIT_CAP_MINUTES;
  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
  });

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title={`Hello, ${employee.name.split(" ")[0]}`}
        description={today}
      />

      {hasWarning ? (
        <div
          role="alert"
          className="mt-6 flex gap-3 rounded-lg border-l-4 border-warn bg-warn-weak px-4 py-3 text-sm text-warn"
        >
          <span aria-hidden className="mt-0.5 text-base leading-none">⚠</span>
          <div>
            <p className="font-semibold">Missed clock-in/out</p>
            <ul className="mt-1 space-y-0.5">
              {missed.openFromPriorDay ? (
                <li>An open session from a previous day (clocked in, never clocked out).</li>
              ) : null}
              {missed.missingDays.length > 0 ? (
                <li>No clock-in recorded on {missed.missingDays.map(formatDateKey).join(", ")}.</li>
              ) : null}
            </ul>
            <Link href="/backdate" className="mt-1.5 inline-block font-medium underline">
              Log a past entry to fix this →
            </Link>
          </div>
        </div>
      ) : null}

      {/* Hero clock panel */}
      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span
              aria-hidden
              className={`grid h-12 w-12 place-items-center rounded-full ${
                clockedIn ? "bg-success-weak text-success" : "bg-slate-100 text-muted"
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${clockedIn ? "animate-pulse bg-success" : "bg-slate-400"}`} />
            </span>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Status</p>
              <p className="text-lg font-semibold">
                {clockedIn ? `Clocked in since ${openSince}` : "Not clocked in"}
              </p>
              <p className="mt-0.5 text-sm text-muted">
                Worked today ·{" "}
                <span className="font-medium tabular-nums text-fg">{formatMinutes(todayMinutes)}</span>
              </p>
            </div>
          </div>
          <ClockButton isClockedIn={clockedIn} />
        </div>
      </Card>

      {/* Stats */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Flexi balance"
          value={balance ? formatBalance(balanceMinutes) : "—"}
          tone={balanceMinutes > 0 ? "success" : balanceMinutes < 0 ? "danger" : "default"}
          hint={
            overCap
              ? "Over the 10h cap — only +10h carries into next month"
              : cappedClipped && balance
                ? `True balance ${formatBalance(balance.trueMinutes)} — flexi above 10h wasn't carried over`
                : "End of yesterday · up to +10h carries over monthly"
          }
        />
        <Stat label="Worked today" value={formatMinutes(todayMinutes)} hint="Resets at local midnight" />
        <Stat
          label="Leave remaining"
          value={leave ? `${leave.remainingHours.toFixed(1)}h` : "—"}
          tone={leave && leave.remainingHours < 0 ? "danger" : "default"}
          hint={
            leave
              ? `of ${leave.entitlementHours.toFixed(1)}h this leave year · ${leave.usedHours.toFixed(1)}h taken`
              : "No entitlement set"
          }
        />
        <Card className="flex flex-col justify-between p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Quick actions</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/calendar"><Badge tone="brand">Calendar</Badge></Link>
            <Link href="/flexi"><Badge tone="neutral">Book flexi</Badge></Link>
            <Link href="/backdate"><Badge tone="neutral">Log past entry</Badge></Link>
          </div>
        </Card>
      </div>
    </RoleShell>
  );
}
