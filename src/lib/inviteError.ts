// Turns a Supabase Auth invite error into a legible, actionable message.
//
// The important case is the email SEND rate limit: without a custom SMTP
// provider, Supabase caps Auth emails (default ~2/hour), so any real CSV import
// of more than a couple of employees fails mid-batch. Supabase's raw error
// ("email rate limit exceeded") tells an admin nothing about the fix, so we
// detect it specifically (429 status / rate-limit code or message) and explain
// what to do. Any other invite error passes through its own message.

interface AuthLikeError {
  code?: string;
  message?: string;
  status?: number;
}

export const SMTP_RATE_LIMIT_MESSAGE =
  "Invite email failed — your Supabase project's email sending limit was reached. " +
  "Configure a custom SMTP provider in Supabase Auth settings before importing more " +
  "than a couple of employees at once.";

/** True when a Supabase Auth error is the email-send rate limit. */
export function isEmailRateLimit(err: AuthLikeError | null | undefined): boolean {
  if (!err) return false;
  const message = err.message ?? "";
  const code = err.code ?? "";
  return err.status === 429 || /rate.?limit/i.test(message) || /rate_limit/i.test(code);
}

/** Friendly per-row message for an invite failure. */
export function inviteErrorMessage(err: AuthLikeError | null | undefined): string {
  if (isEmailRateLimit(err)) return SMTP_RATE_LIMIT_MESSAGE;
  return err?.message ?? "invite failed";
}
