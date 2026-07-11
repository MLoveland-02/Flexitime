import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { Card, Button, Alert, Field, control } from "@/components/ui";
import { signOut } from "@/app/login/actions";
import { changePassword } from "./actions";

/**
 * Standalone (no nav) set-a-new-password screen. Reached as a hard block for any
 * user with must_change_password set (enforced in middleware); the only way off
 * it is to set a password or sign out.
 */
export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  const { error } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span
            aria-hidden
            className="grid h-11 w-11 place-items-center rounded bg-brand-strong text-lg font-bold text-white"
          >
            C
          </span>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">Set your password</h1>
          <p className="mt-1 text-sm text-muted">
            Before you continue, replace the temporary password you were given.
          </p>
        </div>

        <Card className="p-6">
          <form action={changePassword} className="space-y-4">
            {error ? <Alert tone="error">{error}</Alert> : null}

            <Field label="New password" hint="8+ characters">
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                className={control}
              />
            </Field>
            <Field label="Confirm new password">
              <input
                id="confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                className={control}
              />
            </Field>

            <Button type="submit" className="w-full">Save and continue</Button>
          </form>
        </Card>

        <form action={signOut} className="mt-6 text-center">
          <button type="submit" className="text-xs font-medium text-muted underline hover:text-fg">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
