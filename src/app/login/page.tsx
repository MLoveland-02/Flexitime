import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, homePathForRole } from "@/lib/auth/session";
import { Card, Button, Alert, Field, control } from "@/components/ui";
import { signIn } from "./actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  // Already signed in → straight to the right dashboard.
  const current = await getCurrentUser();
  if (current) redirect(homePathForRole(current.employee.role));

  const { error } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span
            aria-hidden
            className="grid h-11 w-11 place-items-center rounded bg-brand-strong text-lg font-bold text-white"
          >
            F
          </span>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">Flexitime Tracker</h1>
          <p className="mt-1 text-sm text-muted">Sign in to your account</p>
        </div>

        <Card className="p-6">
          <form action={signIn} className="space-y-4">
            {error ? <Alert tone="error">{error}</Alert> : null}

            <Field label="Email">
              <input id="email" name="email" type="email" autoComplete="email" required className={control} />
            </Field>
            <Field label="Password">
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className={control}
              />
            </Field>

            <Button type="submit" className="w-full">Sign in</Button>
          </form>
        </Card>

        <p className="mt-6 text-center text-xs text-muted">
          <Link href="/privacy-notice" className="font-medium text-brand underline">
            Staff privacy notice
          </Link>
        </p>
      </div>
    </main>
  );
}
