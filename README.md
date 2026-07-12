# CoreTime

Clock in/out and flexi-balance tracking for one UK employer (pilot, ~25 staff).
Next.js (App Router) + Supabase (Postgres + Auth), hosted on Vercel.
Full spec: `C:\Users\marsh\OneDrive\DMBC Timetrack\flexitime-tracker-spec.md`
(app moved out of OneDrive so the sync engine can't lock the `.next` build cache).

## Build status

All build phases (2–7) complete; only Phase 8 (UAT with the pilot team) remains.

- **Phase 2** — data model + auth: schema + RLS migrations, Supabase Auth, role routing. ✅
- **Phase 3** — isolated rota module + clock in/out + balance engine + 49 Vitest tests. ✅
- **Phase 4** — employee dashboard/calendar/flexi/notifications + manager team view, schedule/core-hours/WTR controls, holiday logging. ✅
- **Phase 5** — correction requests + manager approvals (corrections & bookings) + automatic audit log. ✅
- **Phase 6** — admin panel (company-wide employees, roles, reassignment), CSV timesheet + SAR exports, filterable audit viewer. ✅
- **Phase 7** — versioned privacy notice + retention posture + Section 2 compliance pass (`docs/COMPLIANCE.md`). ✅

Go-live checklist (commercial/config, not code): see `docs/COMPLIANCE.md`.

## First-time setup

> ⚠️ **Data region.** Create the Supabase project pinned to an **EU/UK region
> (London, `eu-west-2`)**. This cannot be migrated later (spec §2.7).

1. Create a Supabase project (EU/UK region).
2. `cp .env.local.example .env.local` and fill in the three values from
   Supabase → Project Settings → API.
3. Apply migrations in order (Studio SQL editor, or the Supabase CLI):
   - `supabase/migrations/0001_schema.sql`
   - `supabase/migrations/0002_rls.sql`
   - `supabase/migrations/0003_hardening.sql`
   - `supabase/migrations/0004_rota_engine.sql`
   - `supabase/migrations/0005_org_isolation.sql` (**critical** — closes the
     cross-tenant RLS gap; see the manual-QA block at the end of the file)
   - `supabase/migrations/0006_forced_password_change.sql`
   - `supabase/migrations/0007_leave_entitlement.sql`
   - `supabase/migrations/0008_superadmin.sql`
   - `supabase/migrations/0009_superadmin_escalation_guard.sql`
   - `supabase/migrations/0010_privacy_notice_org_scope.sql`
4. Create the first admin auth user (Studio → Authentication → Users), then run
   `supabase/seed.sql` after setting `admin_uid` / `admin_email` (see file).
5. `npm install`
6. `npm run dev` → http://localhost:3000

## Before your first real onboarding

> ⚠️ **Configure a custom SMTP provider first.** Supabase's built-in email
> service is rate-limited (about **2 emails/hour** without custom SMTP). Both the
> superadmin "invite an org admin" flow and the **CSV bulk import** send one
> invite email per new user, so importing more than a couple of employees at once
> will fail with a rate-limit error until custom SMTP is set up.
>
> In **Supabase → Authentication → Emails → SMTP Settings**, connect a provider
> (SendGrid, Postmark, AWS SES, etc.) **before** inviting real staff. The
> `/admin/import` page shows a reminder banner about this, and a rate-limited
> import now reports an actionable per-row message rather than a raw error.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (balance-engine edge cases land in Phase 3) |

## Architecture notes

- **Rota is config-driven** (spec §7). `src/domain/rota/rotaEngine.ts` is a
  pattern-agnostic engine (`resolveRota(...)`) driven by DB rows
  (`rota_pattern` / `rota_group` / `rota_pattern_slot` / `rota_slot_effect` and
  effective-dated `rota_group_member`). `contractedMinutesForDay(...)` consumes
  it via an optional `RotaContext` loaded by `src/lib/data/rotaContext.ts`; an
  org with no active pattern (a new tenant) means "standard, no rota". Admins
  define a pattern at `/admin/rota`. The legacy hardcoded 5-week
  `getRotaAdjustment(...)` in `rotaPattern.ts` is retained **only** as the
  equivalence oracle for `tests/rotaEngine.test.ts` / `tests/rotaCutover.test.ts`
  and is otherwise dead (removable in a follow-up).
- **`employee_schedule`** is effective-dated: contracted hours and working days
  are versioned by `effective_from`, so editing them applies forward only and
  never rewrites locked historical days (confirmed decisions). Its
  `rota_anchor_saturday` column is superseded by rota-group membership after the
  cutover and is no longer read by the balance engine.
- **`leave_entitlement`** is effective-dated FTE annual hours; actual
  entitlement is pro-rated at read time (`src/domain/leave/entitlement.ts`)
  against contracted hours and employment dates, never stored pre-prorated.
- **Multi-tenant.** Every user has an `org_id` (superadmins excepted); RLS
  helpers `auth_same_org` / `auth_can_access_employee` (migration 0005) scope all
  admin access to the caller's org. Superadmins (`/superadmin`) create orgs and
  invite each org's first admin.
- **Timestamps** are stored UTC; day/week/month boundaries are computed in
  Europe/London (Phase 3 time helper) so GMT/BST transitions are handled.
- **RLS** (migration 0002) enforces employee/manager/admin access via
  `SECURITY DEFINER` helper functions. The service-role client
  (`src/lib/supabase/admin.ts`) is server-only, for admin exports and engine
  writes.
