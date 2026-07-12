// ============================================================================
// CSV employee import — PURE parsing + validation (no Supabase). Mirrors the
// domain-layer isolation used for rota/balance so it is unit-testable on its
// own; the server action (src/app/admin/import/actions.ts) handles the actual
// provisioning and passes in the DB-derived context (existing emails, the
// manager email→id map) so even manager resolution is validated purely here.
//
// Columns (header row required, order-independent):
//   name, email, role, manager_email, contracted_hours_per_week, working_days,
//   employment_start_date, annual_leave_entitlement_hours, core_hours_start,
//   core_hours_end, leave_taken_dates
//
// Lists (working_days, leave_taken_dates) are pipe-separated. role is read but
// forced to 'employee' — CSV cannot escalate to manager/admin.
// ============================================================================

import type { Weekday } from "@/types/models";
import { isFormulaInjection } from "@/lib/csv";

const REQUIRED_HEADERS = [
  "name",
  "email",
  "role",
  "manager_email",
  "contracted_hours_per_week",
  "working_days",
  "employment_start_date",
  "annual_leave_entitlement_hours",
  "core_hours_start",
  "core_hours_end",
  "leave_taken_dates",
] as const;

const VALID_WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export interface ParsedEmployeeRow {
  rowNumber: number; // 1-based data row (header excluded)
  name: string;
  email: string;
  role: "employee";
  managerEmail: string | null;
  managerId: string | null; // resolved when a manager map is supplied
  contractedHoursPerWeek: number;
  workingDays: Weekday[];
  employmentStartDate: string;
  annualLeaveEntitlementHours: number;
  coreHoursStart: string | null;
  coreHoursEnd: string | null;
  leaveTakenDates: string[];
  /**
   * Non-blocking advisories (F6): e.g. a name/email that begins with a
   * spreadsheet formula character. The row still imports — the value is stored
   * verbatim (NOT silently altered) — but the admin is warned so they can vet it
   * before it lands in the CSV export.
   */
  warnings: string[];
}

export interface RowError {
  rowNumber: number;
  messages: string[];
}

export interface CsvParseResult {
  valid: ParsedEmployeeRow[];
  errors: RowError[];
  /** Set when the file itself is unusable (bad/missing header, no rows). */
  fatal: string | null;
}

export interface CsvParseOptions {
  /** Emails already present in the org — a match is rejected as a duplicate. */
  existingEmails?: Set<string>;
  /** email → employee id, for resolving manager_email to an id. */
  managerEmailToId?: Map<string, string>;
}

// --- small helpers ----------------------------------------------------------

/** Split one CSV line into fields, honouring double-quoted values. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

/** True for a well-formed, real YYYY-MM-DD calendar date. */
function isValidDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** True for a valid HH:MM (24h) time-of-day. */
function isValidTime(s: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  const [h, m] = s.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function splitList(raw: string): string[] {
  return raw
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * Parse and validate the entire CSV up front. Never throws — a malformed header
 * or empty file returns a `fatal` message; per-row problems are collected so the
 * caller can show every issue at once rather than failing on the first.
 */
export function parseEmployeeCsv(text: string, options: CsvParseOptions = {}): CsvParseResult {
  const existingEmails = options.existingEmails ?? new Set<string>();
  const managerMap = options.managerEmailToId ?? null;

  const lines = text
    .split(/\r?\n/)
    .filter((l, i) => (i === 0 ? true : l.trim().length > 0)); // keep header, drop blank data lines

  if (lines.length === 0 || lines[0].trim() === "") {
    return { valid: [], errors: [], fatal: "The file is empty." };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const missing = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    return { valid: [], errors: [], fatal: `Missing required column(s): ${missing.join(", ")}.` };
  }

  const dataLines = lines.slice(1);
  if (dataLines.length === 0) {
    return { valid: [], errors: [], fatal: "The file has a header but no data rows." };
  }

  const col = (fields: string[], name: string): string => {
    const idx = headers.indexOf(name);
    return (fields[idx] ?? "").trim();
  };

  const valid: ParsedEmployeeRow[] = [];
  const errors: RowError[] = [];
  // Track emails seen within the file to catch in-file duplicates too.
  const seenEmails = new Set<string>();

  dataLines.forEach((line, i) => {
    const rowNumber = i + 1;
    const fields = splitCsvLine(line);
    const msgs: string[] = [];

    const name = col(fields, "name");
    if (!name) msgs.push("name is required");

    const email = col(fields, "email").toLowerCase();
    if (!email) msgs.push("email is required");
    else if (!isEmail(email)) msgs.push(`email "${email}" is not a valid email address`);
    else if (existingEmails.has(email)) msgs.push(`email "${email}" already exists`);
    else if (seenEmails.has(email)) msgs.push(`email "${email}" is duplicated in the file`);

    const roleRaw = col(fields, "role").toLowerCase();
    if (roleRaw && roleRaw !== "employee") {
      msgs.push("role must be 'employee' (CSV import cannot set manager/admin)");
    }

    const managerEmailRaw = col(fields, "manager_email").toLowerCase();
    let managerId: string | null = null;
    let managerEmail: string | null = null;
    if (managerEmailRaw) {
      managerEmail = managerEmailRaw;
      if (managerMap) {
        const resolved = managerMap.get(managerEmailRaw);
        if (!resolved) msgs.push(`manager_email "${managerEmailRaw}" does not match an existing employee`);
        else managerId = resolved;
      }
    }

    const hoursRaw = col(fields, "contracted_hours_per_week");
    const hours = Number(hoursRaw);
    if (hoursRaw === "" || Number.isNaN(hours) || hours < 0) {
      msgs.push("contracted_hours_per_week must be a number ≥ 0");
    }

    const workingDays = splitList(col(fields, "working_days")) as Weekday[];
    if (workingDays.length === 0) msgs.push("working_days must list at least one day");
    const badDays = workingDays.filter((d) => !VALID_WEEKDAYS.includes(d));
    if (badDays.length > 0) msgs.push(`working_days has invalid value(s): ${badDays.join(", ")}`);

    const startDate = col(fields, "employment_start_date");
    if (!isValidDateKey(startDate)) msgs.push("employment_start_date must be YYYY-MM-DD");

    const entRaw = col(fields, "annual_leave_entitlement_hours");
    const entitlement = Number(entRaw);
    if (entRaw === "" || Number.isNaN(entitlement) || entitlement < 0) {
      msgs.push("annual_leave_entitlement_hours must be a number ≥ 0");
    }

    const coreStart = col(fields, "core_hours_start");
    const coreEnd = col(fields, "core_hours_end");
    if (coreStart && !isValidTime(coreStart)) msgs.push("core_hours_start must be HH:MM");
    if (coreEnd && !isValidTime(coreEnd)) msgs.push("core_hours_end must be HH:MM");
    if (Boolean(coreStart) !== Boolean(coreEnd)) msgs.push("set both core-hours times, or neither");

    const leaveTaken = splitList(col(fields, "leave_taken_dates"));
    const badLeave = leaveTaken.filter((d) => !isValidDateKey(d));
    if (badLeave.length > 0) msgs.push(`leave_taken_dates has invalid date(s): ${badLeave.join(", ")}`);

    if (email && !existingEmails.has(email) && isEmail(email)) seenEmails.add(email);

    if (msgs.length > 0) {
      errors.push({ rowNumber, messages: msgs });
      return;
    }

    // F6: flag (do NOT strip) values that a spreadsheet would treat as a formula
    // once exported. Non-blocking — the row is still valid and the value is kept
    // verbatim; the admin just sees a warning rather than a silently altered name.
    const warnings: string[] = [];
    if (isFormulaInjection(name)) {
      warnings.push(`name "${name}" starts with a formula character (= + - @) — will be quoted on export`);
    }
    if (isFormulaInjection(email)) {
      warnings.push(`email "${email}" starts with a formula character (= + - @) — will be quoted on export`);
    }

    valid.push({
      rowNumber,
      name,
      email,
      role: "employee",
      managerEmail,
      managerId,
      contractedHoursPerWeek: hours,
      workingDays,
      employmentStartDate: startDate,
      annualLeaveEntitlementHours: entitlement,
      coreHoursStart: coreStart || null,
      coreHoursEnd: coreEnd || null,
      leaveTakenDates: leaveTaken,
      warnings,
    });
  });

  return { valid, errors, fatal: null };
}
