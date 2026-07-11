import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { PageHeader, Button } from "@/components/ui";
import { CalendarGrid } from "@/components/CalendarGrid";
import { loadEmployeeContext } from "@/lib/data/employeeContext";
import { buildCalendarMonth } from "@/domain/calendar/calendarModel";
import { londonDateKey } from "@/lib/time/london";

function monthLabel(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-GB", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
}
function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { userId, employee } = await requireRole("employee", "manager", "admin");
  const supabase = await createSupabaseServerClient();
  const ctx = await loadEmployeeContext(supabase, userId);

  const { m } = await searchParams;
  const todayKey = londonDateKey(new Date());
  const month = m ?? todayKey.slice(0, 7);
  const days = ctx
    ? buildCalendarMonth(
        {
          schedules: ctx.schedules,
          workedByDay: ctx.workedByDay,
          holidays: ctx.holidays,
          bookings: ctx.bookings,
          employmentStart: ctx.calcInput.employmentStart,
          employmentEnd: ctx.calcInput.employmentEnd,
          rota: ctx.rota,
        },
        `${month}-15`,
      )
    : [];

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Calendar"
        description="Select a day to see hours worked, flexi, and to book a flexi day."
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/calendar?m=${shiftMonth(month, -1)}`}>
              <Button variant="secondary" size="sm" aria-label="Previous month">←</Button>
            </Link>
            <span className="min-w-[9rem] text-center text-sm font-semibold">{monthLabel(month)}</span>
            <Link href={`/calendar?m=${shiftMonth(month, 1)}`}>
              <Button variant="secondary" size="sm" aria-label="Next month">→</Button>
            </Link>
          </div>
        }
      />

      <CalendarGrid days={days} todayKey={todayKey} />
    </RoleShell>
  );
}
