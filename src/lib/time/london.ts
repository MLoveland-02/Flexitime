// Europe/London time helpers.
//
// Timestamps are stored in UTC; all day/week/month boundaries for balance
// calculations, the rota pattern and the WTR average are computed in
// Europe/London so GMT↔BST transitions are handled automatically (spec §6).
//
// A "date key" here is a London calendar date as 'YYYY-MM-DD'. Weekday and
// day-arithmetic on date keys are timezone-agnostic (a calendar date's weekday
// doesn't depend on offset), so those use UTC-noon internally to stay clear of
// DST edges. Only the UTC<->wall-clock conversions consult the real offset.

import type { Weekday } from "@/types/models";

const TZ = "Europe/London";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

interface LondonParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getParts(instant: Date): LondonParts {
  const map: Record<string, string> = {};
  for (const p of partsFormatter.formatToParts(instant)) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/** London offset (ms) at a UTC instant: 0 in GMT, +3_600_000 in BST. */
function londonOffsetMs(instant: Date): number {
  const p = getParts(instant);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asIfUtc - instant.getTime();
}

const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function splitKey(dateKey: string): [number, number, number] {
  const [y, m, d] = dateKey.split("-").map(Number);
  return [y, m, d];
}

/** UTC-noon of a date key — safe anchor for tz-agnostic date arithmetic. */
function keyNoonUtc(dateKey: string): number {
  const [y, m, d] = splitKey(dateKey);
  return Date.UTC(y, m - 1, d, 12);
}

/** The London calendar date ('YYYY-MM-DD') a UTC instant falls on. */
export function londonDateKey(instant: Date): string {
  const p = getParts(instant);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Weekday of a London calendar date. */
export function londonWeekday(dateKey: string): Weekday {
  const dow = new Date(keyNoonUtc(dateKey)).getUTCDay();
  return WEEKDAYS[dow];
}

/** London wall-clock time-of-day, in minutes past local midnight. */
export function londonMinutesOfDay(instant: Date): number {
  const p = getParts(instant);
  return p.hour * 60 + p.minute;
}

/** Parse a 'HH:MM' or 'HH:MM:SS' time string to minutes past midnight. */
export function timeStringToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Convert a London wall-clock time to the corresponding UTC instant (DST-safe).
 * `local` is 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM[:SS]' (e.g. a datetime-local
 * input value), interpreted as Europe/London local time.
 */
export function londonWallToUtc(local: string): Date {
  const [datePart, timePart = "00:00"] = local.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [H, M, S = 0] = timePart.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, H, M, S);
  // Guess with the offset at the naive instant, then re-check at the computed
  // instant so we land correctly on the two DST-transition days each year.
  const offset1 = londonOffsetMs(new Date(naive));
  let utc = naive - offset1;
  const offset2 = londonOffsetMs(new Date(utc));
  if (offset2 !== offset1) utc = naive - offset2;
  return new Date(utc);
}

/** The UTC instant of 00:00 London on the given date (DST-correct). */
export function startOfLondonDayUTC(dateKey: string): Date {
  return londonWallToUtc(`${dateKey}T00:00`);
}

/** Add (or subtract) whole days to a date key. */
export function addDays(dateKey: string, n: number): string {
  const t = keyNoonUtc(dateKey) + n * 86_400_000;
  const dt = new Date(t);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from a to b (b - a). Negative if b is before a. */
export function daysBetween(a: string, b: string): number {
  return Math.round((keyNoonUtc(b) - keyNoonUtc(a)) / 86_400_000);
}

/** First and last date keys of the London calendar month containing dateKey. */
export function calendarMonthOf(dateKey: string): { start: string; end: string } {
  const [y, m] = splitKey(dateKey);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay)}` };
}

/** Inclusive list of date keys from start to end. */
export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; daysBetween(d, end) >= 0; d = addDays(d, 1)) out.push(d);
  return out;
}
