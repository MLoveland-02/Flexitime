// Minimal, safe CSV builder (RFC 4180-ish): quotes fields containing comma,
// quote or newline, and doubles embedded quotes. CRLF line endings so Excel is
// happy. This is the "official record" output since there's no payroll API.

export type CsvCell = string | number | boolean | null | undefined;

// F6: a cell whose first character is one of these is interpreted as a formula
// by Excel / Google Sheets when the CSV is opened. Employee names/emails flow
// into the "official record" timesheet export, so a crafted value like
// `=HYPERLINK(...)` or `+cmd|'/C calc'!A1` would execute in the admin's context.
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** True if a value would be treated as a formula by a spreadsheet on open. */
export function isFormulaInjection(v: CsvCell): boolean {
  const s = v === null || v === undefined ? "" : String(v);
  return FORMULA_TRIGGER.test(s);
}

function escapeCell(v: CsvCell): string {
  let s = v === null || v === undefined ? "" : String(v);
  // F6: neutralise formula injection — prefix a single quote so the spreadsheet
  // renders the value as literal text, and always quote such a cell.
  const neutralise = FORMULA_TRIGGER.test(s);
  if (neutralise) s = "'" + s;
  return neutralise || /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCell).join(","));
  return lines.join("\r\n");
}

/** Build an attachment Response for a CSV download. */
export function csvResponse(filename: string, csv: string): Response {
  // Prepend a UTF-8 BOM so Excel detects encoding for names with accents.
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
