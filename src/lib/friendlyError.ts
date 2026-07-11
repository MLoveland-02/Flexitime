// Turns a Postgres/Supabase write error into a message that's safe and legible
// for a non-technical user, instead of leaking raw constraint text like
// 'null value in column "org_id" ... violates not-null constraint'.

interface DbError {
  code?: string;
  message?: string;
}

export function friendlyDbError(error: DbError | null | undefined, fallback: string): string {
  switch (error?.code) {
    case "23505": // unique_violation
      return "That email address is already in use by another employee.";
    case "23503": // foreign_key_violation
      return "A linked record (such as the selected manager) no longer exists.";
    case "23502": // not_null_violation
    case "23514": // check_violation (e.g. the org-required constraint)
      return "This employee couldn't be linked to an organisation. Please contact your administrator.";
    default:
      return fallback;
  }
}
