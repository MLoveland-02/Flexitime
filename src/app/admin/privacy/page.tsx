import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RoleShell } from "@/components/RoleShell";
import { Card, Button, Alert, Badge, Field, PageHeader, SectionLabel, control } from "@/components/ui";
import { publishPrivacyNotice } from "./actions";

export default async function PrivacyAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("admin");
  const supabase = await createSupabaseServerClient();
  const { ok, error } = await searchParams;

  const { data: versions } = await supabase
    .from("privacy_notice_version")
    .select("version_number, content, effective_from, created_at")
    .order("version_number", { ascending: false });

  const nowIso = new Date().toISOString();
  const live = (versions ?? []).find((v) => v.effective_from <= nowIso);

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Privacy notice"
        description="Immutable versions — the notice live on any date is always provable."
        actions={<Link href="/admin"><Button variant="secondary" size="sm">← Admin</Button></Link>}
      />

      {ok ? <Alert tone="ok" className="mt-4">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

      <p className="mt-4 max-w-2xl text-sm text-muted">
        The employer (data controller) supplies the legally-reviewed text; publish it here to replace
        the placeholder before go-live. Public page:{" "}
        <Link href="/privacy-notice" className="font-medium text-brand underline">/privacy-notice</Link>.
        {live ? <> Currently live: <span className="font-medium text-fg">v{live.version_number}</span>.</> : null}
      </p>

      <div className="mt-6">
        <SectionLabel>Publish a new version</SectionLabel>
        <Card className="mt-2 max-w-2xl p-5">
          <form action={publishPrivacyNotice} className="grid gap-4 text-sm">
            <Field label="Effective from" hint="blank = now">
              <input name="effective_from" type="datetime-local" className={control} />
            </Field>
            <Field label="Content" hint="Markdown">
              <textarea
                name="content"
                rows={10}
                required
                className={`${control} font-mono text-xs`}
                placeholder="# Staff Privacy Notice&#10;&#10;What we collect, why, lawful basis, retention (6 years), who has access, how to make a SAR…"
              />
            </Field>
            <Button type="submit" className="justify-self-start">Publish version</Button>
          </form>
        </Card>
      </div>

      <div className="mt-8">
        <SectionLabel>Version history</SectionLabel>
        {(versions ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">No versions yet.</p>
        ) : (
          <Card className="mt-2 divide-y divide-hairline text-sm">
            {(versions ?? []).map((v) => (
              <div key={v.version_number} className="px-4 py-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    v{v.version_number}
                    {live && v.version_number === live.version_number ? (
                      <Badge tone="success" className="ml-2">live</Badge>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted">
                    effective {new Date(v.effective_from).toLocaleString("en-GB", { timeZone: "Europe/London" })}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-muted">{v.content.slice(0, 200)}</p>
              </div>
            ))}
          </Card>
        )}
      </div>
    </RoleShell>
  );
}
