// Correction requests store their proposed edit as a free-form JSONB column
// (`correction_request.requested_change`). RLS constrains WHO may insert a
// request but not the SHAPE of that JSON, so a request inserted directly
// (bypassing the UI's submitCorrection, which only ever writes the three fields
// below) could carry extra keys. When a manager approves it, those keys must
// NOT be mass-assigned onto the time_entry row — e.g. an injected `employee_id`
// would reassign worked time to another person (security-review F3).
//
// pickAllowedChange() is the single source of truth for which columns an
// approval may touch. Keep it pure so it is unit-testable without Supabase.

export const CORRECTION_ALLOWED_FIELDS = [
  "clock_in_at",
  "clock_out_at",
  "break_minutes",
] as const;

export type CorrectionField = (typeof CORRECTION_ALLOWED_FIELDS)[number];

/**
 * Return only the whitelisted keys from a (possibly untrusted) requested_change
 * payload. Unknown keys (employee_id, id, is_backdated, entry_type, …) are
 * dropped. Non-object input yields an empty patch.
 */
export function pickAllowedChange(
  requestedChange: unknown,
): Partial<Record<CorrectionField, unknown>> {
  if (!requestedChange || typeof requestedChange !== "object") return {};
  const allowed = CORRECTION_ALLOWED_FIELDS as readonly string[];
  const out: Partial<Record<CorrectionField, unknown>> = {};
  for (const [key, value] of Object.entries(requestedChange as Record<string, unknown>)) {
    if (allowed.includes(key)) out[key as CorrectionField] = value;
  }
  return out;
}
