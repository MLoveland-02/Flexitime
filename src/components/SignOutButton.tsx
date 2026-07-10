import { signOut } from "@/app/login/actions";

/** Sign out — styled to sit on the deep-purple header. */
export function SignOutButton() {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="inline-flex h-8 items-center rounded border border-white/40 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/10"
      >
        Sign out
      </button>
    </form>
  );
}
