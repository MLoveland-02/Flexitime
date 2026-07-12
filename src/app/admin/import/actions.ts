"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { writeAudit } from "@/lib/data/audit";
import { insertLeaveEntitlement } from "@/lib/data/leaveEntitlement";
import { inviteErrorMessage } from "@/lib/inviteError";
import { parseEmployeeCsv, type CsvParseResult } from "@/domain/import/csvEmployeeImport";

/**
 * Load the org-scoped context the pure parser needs: existing emails (for
 * duplicate detection) and an email→id map (for manager resolution). Uses the
 * RLS server client, so it only ever sees the caller's own org.
 */
async function loadOrgContext() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("employee").select("id, email");
  const existingEmails = new Set<string>();
  const managerEmailToId = new Map<string, string>();
  for (const e of data ?? []) {
    const email = String(e.email).toLowerCase();
    existingEmails.add(email);
    managerEmailToId.set(email, e.id);
  }
  return { existingEmails, managerEmailToId };
}

export interface PreviewState {
  result: CsvParseResult | null;
  csv: string;
}

/** useActionState handler: parse + validate the pasted CSV for the preview. */
export async function previewImport(
  _prev: PreviewState,
  formData: FormData,
): Promise<PreviewState> {
  await requireRole("admin");
  const csv = String(formData.get("csv") ?? "");
  if (!csv.trim()) {
    return { result: { valid: [], errors: [], fatal: "Paste or upload a CSV first." }, csv };
  }
  const ctx = await loadOrgContext();
  const result = parseEmployeeCsv(csv, ctx);
  return { result, csv };
}

/**
 * Commit the import. Re-parses the same CSV (source of truth), then provisions
 * each valid row in its own best-effort unit of work: invite → employee →
 * schedule → entitlement → holidays → audit. A failure rolls back that row
 * (deleting the employee cascades schedule/entitlement/holiday) and is reported;
 * the rest of the batch continues. Invited users set their own password via the
 * Supabase invite email, so they never hit the forced-change flow (Section 4).
 */
export async function commitImport(formData: FormData) {
  const { userId, employee: actor } = await requireRole("admin");
  const csv = String(formData.get("csv") ?? "");

  const ctx = await loadOrgContext();
  const parsed = parseEmployeeCsv(csv, ctx);
  if (parsed.fatal) {
    redirect(`/admin/import?error=` + encodeURIComponent(parsed.fatal));
  }
  if (parsed.valid.length === 0) {
    redirect(`/admin/import?error=` + encodeURIComponent("No valid rows to import."));
  }

  const admin = createSupabaseAdminClient();
  const failures: string[] = [];
  let imported = 0;

  const rollback = async (id: string) => {
    await admin.from("employee").delete().eq("id", id); // cascades child rows
    await admin.auth.admin.deleteUser(id);
  };

  for (const row of parsed.valid) {
    // 1. Invite (Supabase sends its own set-password email — no temp password).
    const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(row.email);
    if (inviteErr || !invited?.user) {
      // Surface the email-send rate limit as an actionable message (configure
      // custom SMTP) rather than Supabase's opaque "email rate limit exceeded".
      failures.push(`row ${row.rowNumber} (${row.email}): ${inviteErrorMessage(inviteErr)}`);
      continue;
    }
    const newId = invited.user.id;

    // 2. Employee (role forced to employee by the parser; invited → no forced change).
    const { error: empErr } = await admin.from("employee").insert({
      id: newId,
      name: row.name,
      email: row.email,
      role: "employee",
      org_id: actor.org_id,
      manager_id: row.managerId,
      core_hours_start: row.coreHoursStart,
      core_hours_end: row.coreHoursEnd,
      wtr_opted_out: false,
      employment_start_date: row.employmentStartDate,
      active: true,
      must_change_password: false,
    });
    if (empErr) {
      await admin.auth.admin.deleteUser(newId);
      failures.push(`row ${row.rowNumber} (${row.email}): ${empErr.message}`);
      continue;
    }

    // 3. Effective-dated schedule from the employment start date.
    const { error: schedErr } = await admin.from("employee_schedule").insert({
      employee_id: newId,
      effective_from: row.employmentStartDate,
      contracted_hours_per_week: row.contractedHoursPerWeek,
      working_days: row.workingDays,
    });
    if (schedErr) {
      await rollback(newId);
      failures.push(`row ${row.rowNumber} (${row.email}): ${schedErr.message}`);
      continue;
    }

    // 4. FTE entitlement, effective from the employment start date (pro-rated at
    //    read time — never a pre-prorated number). Shared with the Add-employee form.
    const { error: entErr } = await insertLeaveEntitlement(
      admin,
      newId,
      row.employmentStartDate,
      row.annualLeaveEntitlementHours,
    );
    if (entErr) {
      await rollback(newId);
      failures.push(`row ${row.rowNumber} (${row.email}): ${entErr.message}`);
      continue;
    }

    // 5. Backfill holiday_entry for leave already taken this leave year, so the
    //    remaining-balance calc stays derived from holiday rows.
    if (row.leaveTakenDates.length > 0) {
      const { error: holErr } = await admin.from("holiday_entry").insert(
        row.leaveTakenDates.map((d) => ({ employee_id: newId, date: d, logged_by: userId })),
      );
      if (holErr) {
        await rollback(newId);
        failures.push(`row ${row.rowNumber} (${row.email}): ${holErr.message}`);
        continue;
      }
    }

    // 6. Audit one entry per employee created.
    await writeAudit({
      actorId: userId,
      action: "employee_bulk_imported",
      targetType: "employee",
      targetId: newId,
      newValue: { name: row.name, email: row.email },
      reason: "bulk import",
    });

    imported++;
  }

  const summary =
    `Imported ${imported} of ${parsed.valid.length} employee(s).` +
    (failures.length
      ? ` ${failures.length} failed — ${failures.slice(0, 8).join("; ")}${failures.length > 8 ? "; …" : ""}`
      : "");
  redirect(`/admin/import?${failures.length ? "error" : "ok"}=` + encodeURIComponent(summary));
}
