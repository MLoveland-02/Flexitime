"use client";

import { useActionState, useEffect, useState, type ChangeEvent } from "react";
import { Card, Button, Alert, SectionLabel, control } from "@/components/ui";
import { previewImport, commitImport, type PreviewState } from "./actions";

const SMTP_NOTICE_KEY = "coretime.import.smtpNoticeDismissed";

/**
 * One-time, dismissible heads-up shown BEFORE an admin starts an import, so the
 * email-send rate limit is discovered up front rather than mid-batch (Phase 6
 * finding). Persisted in localStorage so it stays dismissed per browser.
 */
function SmtpNotice() {
  const [dismissed, setDismissed] = useState(true); // assume dismissed until we read storage (avoids a flash)
  useEffect(() => {
    setDismissed(localStorage.getItem(SMTP_NOTICE_KEY) === "1");
  }, []);
  if (dismissed) return null;
  return (
    <Alert tone="warn" className="max-w-3xl">
      <div className="flex items-start justify-between gap-3">
        <p>
          <span className="font-semibold">Before your first real import:</span> Supabase&rsquo;s built-in email
          sending is rate-limited (about 2 per hour). Each imported employee is sent an invite email, so importing
          more than a couple at once will fail until you configure a{" "}
          <span className="font-semibold">custom SMTP provider</span> in Supabase Auth settings.
        </p>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(SMTP_NOTICE_KEY, "1");
            setDismissed(true);
          }}
          className="shrink-0 text-xs font-medium underline hover:no-underline"
        >
          Dismiss
        </button>
      </div>
    </Alert>
  );
}

const TEMPLATE_HEADER =
  "name,email,role,manager_email,contracted_hours_per_week,working_days," +
  "employment_start_date,annual_leave_entitlement_hours,core_hours_start,core_hours_end,leave_taken_dates";

const th = "px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted";
const td = "px-3 py-2 align-top";

const initial: PreviewState = { result: null, csv: "" };

export function ImportClient() {
  const [csv, setCsv] = useState("");
  const [state, formAction, pending] = useActionState(previewImport, initial);

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then(setCsv);
  }

  const result = state.result;
  const canCommit = result && !result.fatal && result.valid.length > 0;
  const warnedRows = result?.valid.filter((r) => r.warnings.length > 0) ?? [];

  return (
    <div className="space-y-6">
      <SmtpNotice />

      {/* Paste / upload + preview */}
      <Card className="max-w-3xl p-5">
        <form action={formAction} className="space-y-3">
          <SectionLabel>1. Paste or upload CSV</SectionLabel>
          <p className="text-xs text-muted">
            Header row required. Columns: <code className="break-all">{TEMPLATE_HEADER}</code>.
            Lists (working_days, leave_taken_dates) are pipe-separated, e.g.{" "}
            <code>mon|tue|wed</code>.
          </p>
          <input type="file" accept=".csv,text/csv" onChange={onFile} className="block text-sm" />
          <textarea
            name="csv"
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            rows={8}
            spellCheck={false}
            placeholder={`${TEMPLATE_HEADER}\nJane Doe,jane@x.co.uk,employee,boss@x.co.uk,37,mon|tue|wed|thu|fri,2026-01-06,259,10:00,16:00,`}
            className={`${control} font-mono text-xs`}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Checking…" : "Preview"}
          </Button>
        </form>
      </Card>

      {/* Preview results */}
      {result ? (
        result.fatal ? (
          <Alert tone="error" className="max-w-3xl">{result.fatal}</Alert>
        ) : (
          <div className="space-y-4">
            <SectionLabel>
              2. Review · {result.valid.length} ready · {result.errors.length} with errors
            </SectionLabel>

            {result.errors.length > 0 ? (
              <Card className="max-w-3xl overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-hairline">
                    <tr>
                      <th className={th}>Row</th>
                      <th className={th}>Problems</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {result.errors.map((e) => (
                      <tr key={e.rowNumber}>
                        <td className={td}>{e.rowNumber}</td>
                        <td className={`${td} text-danger`}>{e.messages.join("; ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ) : null}

            {warnedRows.length > 0 ? (
              <Alert tone="warn" className="max-w-3xl">
                <span className="font-semibold">
                  {warnedRows.length} row{warnedRows.length === 1 ? "" : "s"} flagged (will still import):
                </span>
                <ul className="mt-1 list-disc pl-5">
                  {warnedRows.map((r) => (
                    <li key={r.rowNumber}>Row {r.rowNumber}: {r.warnings.join("; ")}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}

            {result.valid.length > 0 ? (
              <Card className="max-w-3xl overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-hairline">
                    <tr>
                      <th className={th}>Name</th>
                      <th className={th}>Email</th>
                      <th className={th}>Hours</th>
                      <th className={th}>Days</th>
                      <th className={th}>Start</th>
                      <th className={th}>Entitlement</th>
                      <th className={th}>Leave taken</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {result.valid.map((r) => (
                      <tr key={r.rowNumber} className="hover:bg-slate-50">
                        <td className={td}>{r.name}</td>
                        <td className={td}>{r.email}</td>
                        <td className={td}>{r.contractedHoursPerWeek}</td>
                        <td className={td}>{r.workingDays.join(" ")}</td>
                        <td className={td}>{r.employmentStartDate}</td>
                        <td className={td}>{r.annualLeaveEntitlementHours}h</td>
                        <td className={td}>{r.leaveTakenDates.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ) : null}

            {canCommit ? (
              <form action={commitImport} className="max-w-3xl">
                <input type="hidden" name="csv" value={state.csv} />
                <p className="mb-2 text-xs text-muted">
                  Each imported employee is sent a Supabase invite email to set their own
                  password. Rows with errors above are skipped.
                </p>
                <Button type="submit" variant="success">
                  Import {result.valid.length} employee{result.valid.length === 1 ? "" : "s"}
                </Button>
              </form>
            ) : (
              <Alert tone="warn" className="max-w-3xl">No valid rows to import — fix the errors above and preview again.</Alert>
            )}
          </div>
        )
      ) : null}
    </div>
  );
}
