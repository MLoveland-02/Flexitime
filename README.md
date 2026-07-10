# Flexitime Tracker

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
4. Create the first admin auth user (Studio → Authentication → Users), then run
   `supabase/seed.sql` after setting `admin_uid` / `admin_email` (see file).
5. `npm install`
6. `npm run dev` → http://localhost:3000

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (balance-engine edge cases land in Phase 3) |

## Architecture notes

- **`src/domain/rota/`** (Phase 3) isolates this team's 5-week rota behind a
  single `getRotaAdjustment(...)` function — no rota constants leak into the
  balance engine, so it can be swapped/removed for a future team (spec §7).
- **`employee_schedule`** is effective-dated: contracted hours, working days and
  the rota anchor are versioned by `effective_from`, so editing them applies
  forward only and never rewrites locked historical days (confirmed decisions).
- **Timestamps** are stored UTC; day/week/month boundaries are computed in
  Europe/London (Phase 3 time helper) so GMT/BST transitions are handled.
- **RLS** (migration 0002) enforces employee/manager/admin access via
  `SECURITY DEFINER` helper functions. The service-role client
  (`src/lib/supabase/admin.ts`) is server-only, for admin exports and engine
  writes.
