import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { RoleShell } from "@/components/RoleShell";
import { Alert, Button, PageHeader } from "@/components/ui";
import { ImportClient } from "./ImportClient";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { employee } = await requireRole("admin");
  const { ok, error } = await searchParams;

  return (
    <RoleShell employee={employee}>
      <PageHeader
        title="Bulk import employees"
        description="Provision staff from a CSV: login invite, schedule, entitlement and leave already taken."
        actions={
          <Link href="/admin"><Button variant="secondary" size="sm">← Admin</Button></Link>
        }
      />

      {ok ? <Alert tone="ok" className="mt-4 max-w-3xl">{ok}</Alert> : null}
      {error ? <Alert tone="error" className="mt-4 max-w-3xl">{error}</Alert> : null}

      <div className="mt-6">
        <ImportClient />
      </div>
    </RoleShell>
  );
}
