// Minimal, safe CSV builder (RFC 4180-ish): quotes fields containing comma,
// quote or newline, and doubles embedded quotes. CRLF line endings so Excel is
// happy. This is the "official record" output since there's no payroll API.

export type CsvCell = string | number | boolean | null | undefined;

function escapeCell(v: CsvCell): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
