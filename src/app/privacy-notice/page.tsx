import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Card } from "@/components/ui";

// Public (unauthenticated) — linked from the login page. Shows the currently
// effective privacy notice version.
export default async function PrivacyNoticePage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("privacy_notice_version")
    .select("version_number, content, effective_from")
    .lte("effective_from", new Date().toISOString())
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div className="min-h-screen">
      <header className="bg-brand-strong text-white">
        <div className="mx-auto flex h-14 max-w-2xl items-center px-4 sm:px-6">
          <Link href="/login" className="text-sm font-medium text-white/90 hover:text-white">
            ← Back to sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">Staff Privacy Notice</h1>
        {data ? (
          <>
            <p className="mt-1 text-xs text-muted">
              Version {data.version_number} · effective{" "}
              {new Date(data.effective_from).toLocaleDateString("en-GB")}
            </p>
            <Card className="mt-4 p-6">
              <article className="whitespace-pre-wrap text-sm leading-relaxed text-fg">
                {data.content}
              </article>
            </Card>
          </>
        ) : (
          <p className="mt-4 text-sm text-muted">No privacy notice has been published yet.</p>
        )}
      </main>
    </div>
  );
}
