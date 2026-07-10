"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Card, Button } from "@/components/ui";
import { formatBalance, formatDateKey, formatMinutes } from "@/lib/format";
import type { CalendarDay } from "@/domain/calendar/calendarModel";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_INDEX: Record<string, number> = {
  mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6,
};

function Mark({ children, tone }: { children: string; tone: "rota" | "off" | "holiday" | "flexi" }) {
  const styles = {
    rota: "bg-brand-weak text-brand",
    off: "bg-slate-100 text-muted",
    holiday: "bg-warn-weak text-warn",
    flexi: "bg-success-weak text-success",
  }[tone];
  return <span className={cn("block truncate rounded px-1.5 py-0.5 text-[10px] font-medium", styles)}>{children}</span>;
}

function dayMarks(day: CalendarDay) {
  const marks: { tone: "rota" | "off" | "holiday" | "flexi"; text: string }[] = [];
  if (day.rotaKind === "rota_saturday" || day.rotaKind === "rota_sunday") marks.push({ tone: "rota", text: "Rota ½-day" });
  if (day.rotaKind === "comp_tuesday") marks.push({ tone: "off", text: "Day off" });
  if (day.isHoliday) marks.push({ tone: "holiday", text: "Holiday" });
  if (day.booking) marks.push({ tone: "flexi", text: `Flexi ${day.booking.hoursRequested}h · ${day.booking.status}` });
  return marks;
}

function DayCell({
  day,
  todayKey,
  selected,
  onSelect,
}: {
  day: CalendarDay;
  todayKey: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const dayNum = Number(day.dateKey.slice(-2));
  const isPast = day.dateKey < todayKey;
  const isToday = day.dateKey === todayKey;
  const delta = day.flexiDeltaMinutes;
  const showDelta = isPast && (day.contractedMinutes > 0 || day.workedMinutes > 0);
  const weekend = day.weekday === "sat" || day.weekday === "sun";

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex min-h-[92px] flex-col rounded-lg border p-2 text-left text-xs transition-colors",
        day.inEmployment ? "border-hairline bg-surface hover:border-brand/50" : "border-transparent bg-slate-50/60 text-slate-300",
        weekend && day.inEmployment && "bg-slate-50/40",
        isToday && !selected && "ring-1 ring-brand",
        selected && "ring-2 ring-brand",
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold",
            isToday ? "bg-brand text-brand-fg" : "text-fg",
          )}
        >
          {dayNum}
        </span>
        {showDelta ? (
          <span className={cn("tabular-nums font-semibold", delta > 0 ? "text-success" : delta < 0 ? "text-danger" : "text-muted")}>
            {formatBalance(delta)}
          </span>
        ) : null}
      </div>

      {day.workedMinutes > 0 && !day.isHoliday ? (
        <p className="mt-1 tabular-nums text-muted">{formatMinutes(day.workedMinutes)}</p>
      ) : null}

      <div className="mt-auto space-y-1 pt-1">
        {dayMarks(day).map((m) => <Mark key={m.text} tone={m.tone}>{m.text}</Mark>)}
      </div>
    </button>
  );
}

function DayDetail({ day, todayKey }: { day: CalendarDay; todayKey: string }) {
  const isFuture = day.dateKey > todayKey;
  const marks = dayMarks(day);
  return (
    <Card className="mt-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-bold tracking-tight">{formatDateKey(day.dateKey)}</h3>
        {isFuture && !day.booking ? (
          <Link href={`/flexi?date=${day.dateKey}`}>
            <Button size="sm">Book a flexi day →</Button>
          </Link>
        ) : null}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted">Worked</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{formatMinutes(day.workedMinutes)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted">Contracted</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{formatMinutes(day.contractedMinutes)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted">Flexi</dt>
          <dd
            className={cn(
              "mt-0.5 font-semibold tabular-nums",
              day.flexiDeltaMinutes > 0 ? "text-success" : day.flexiDeltaMinutes < 0 ? "text-danger" : "",
            )}
          >
            {day.dateKey < todayKey ? formatBalance(day.flexiDeltaMinutes) : "—"}
          </dd>
        </div>
      </dl>

      {marks.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {marks.map((m) => <Mark key={m.text} tone={m.tone}>{m.text}</Mark>)}
        </div>
      ) : null}

      {isFuture && day.booking ? (
        <p className="mt-3 text-xs text-muted">
          A flexi booking already exists for this day ({day.booking.hoursRequested}h · {day.booking.status}).
        </p>
      ) : null}
    </Card>
  );
}

export function CalendarGrid({ days, todayKey }: { days: CalendarDay[]; todayKey: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const leading = days.length > 0 ? WEEKDAY_INDEX[days[0].weekday] : 0;
  const selectedDay = days.find((d) => d.dateKey === selected) ?? null;

  return (
    <>
      <Card className="mt-6 p-3 sm:p-4">
        <div className="grid grid-cols-7 gap-1.5">
          {WEEK.map((w) => (
            <div key={w} className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wider text-muted">
              {w}
            </div>
          ))}
          {Array.from({ length: leading }).map((_, i) => <div key={`b-${i}`} />)}
          {days.map((day) => (
            <DayCell
              key={day.dateKey}
              day={day}
              todayKey={todayKey}
              selected={day.dateKey === selected}
              onSelect={() => setSelected(day.dateKey)}
            />
          ))}
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
        <Legend tone="bg-success" label="Flexi gained" />
        <Legend tone="bg-danger" label="Flexi used / short" />
        <Legend tone="bg-brand" label="Rota half-day" />
        <Legend tone="bg-warn" label="Holiday" />
      </div>

      {selectedDay ? (
        <DayDetail day={selectedDay} todayKey={todayKey} />
      ) : (
        <p className="mt-4 text-sm text-muted">Select a day to see its detail and book flexi.</p>
      )}
    </>
  );
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={cn("h-2.5 w-2.5 rounded-full", tone)} />
      {label}
    </span>
  );
}
