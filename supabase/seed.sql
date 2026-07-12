-- ============================================================================
-- Seed — bootstrap the first Admin/HR user and an initial privacy notice.
-- ----------------------------------------------------------------------------
-- Employee rows are keyed to auth.users(id), so the auth user must exist first.
--
-- Bootstrap steps (run once, after migrations):
--   1. In Supabase Studio → Authentication → Users → "Add user", create the
--      first admin (email + password). Copy their UUID.
--   2. Replace ':admin_uid' and the email below, then run this file
--      (Studio SQL editor, or: psql "$DATABASE_URL" -f supabase/seed.sql).
--
-- After this, that admin can create managers/employees from the Admin panel
-- (Phase 6), each provisioned with their own login (spec Section 1).
-- ============================================================================

-- '858603a3-bce2-4ad6-b18a-41df77a28c6e'
-- 'marshalaldham97@gmail.com'

-- The admin must belong to an organization (migration 0008 allows a null org_id
-- ONLY for superadmins). Migration 0004 seeds the pilot org (Doncaster MBC), so
-- we attach the admin to the earliest-created org. If you run multiple tenants,
-- replace the subquery with a specific org id.
--
-- The ON CONFLICT clause also REPAIRS an admin that was previously seeded with a
-- null org_id: re-running this file backfills it (coalesce keeps any existing
-- org, so it never reassigns an admin who already has one).
insert into employee (id, name, email, role, org_id, employment_start_date, active)
values (
  :'admin_uid',
  'HR Admin',
  :'admin_email',
  'admin',
  (select id from organization order by created_at asc, name asc limit 1),
  current_date,
  true
)
on conflict (id) do update
  set org_id = coalesce(employee.org_id, excluded.org_id);

-- Every employee needs a schedule row in effect from their start date so the
-- balance engine can resolve a contracted target. Admin defaults to full-time
-- Mon–Fri; adjust or remove if the admin does not clock time.
insert into employee_schedule (employee_id, effective_from, contracted_hours_per_week, working_days)
values (:'admin_uid', current_date, 37.00, '{mon,tue,wed,thu,fri}')
on conflict (employee_id, effective_from) do nothing;

-- ---------------------------------------------------------------------------
-- First SUPERADMIN (platform operator) — bootstrap once, by hand.
-- ---------------------------------------------------------------------------
-- There is no self-serve signup, so the very first superadmin is created the
-- same way as the first admin above: create the auth user in Studio →
-- Authentication → Users, copy their UUID, then insert an employee row with
-- role 'superadmin' and a NULL org_id (a superadmin belongs to no single
-- tenant — see migration 0008's check constraint). After that, they create
-- organizations and invite each org's first admin from /superadmin.
--
-- Uncomment and fill in to seed one:
--
-- insert into employee (id, name, email, role, org_id, employment_start_date, active)
-- values (
--   :'superadmin_uid',
--   'Platform Superadmin',
--   :'superadmin_email',
--   'superadmin',
--   null,           -- superadmin only: not scoped to any org
--   current_date,
--   true
-- )
-- on conflict (id) do nothing;
-- Note: a superadmin has NO employee_schedule / leave_entitlement — they don't
-- clock time. Do not add a schedule row for them.

-- Placeholder privacy notice (v1). Replace `content` with the employer's
-- legally-reviewed text before go-live (Phase 7). Kept versioned so the live
-- version at any date is provable (spec Section 2.1 / 4).
insert into privacy_notice_version (org_id, version_number, content, effective_from)
values (
  (select id from organization order by created_at asc, name asc limit 1),
  1,
  '# Staff Privacy Notice (PLACEHOLDER — NOT YET APPROVED)

This is placeholder text. Before go-live, the employer (data controller) must
supply legally-reviewed content covering: what is collected, why, the lawful
basis (UK GDPR Art. 6(1)(b) contract + 6(1)(c) legal obligation / WTR 1998),
the 6-year retention period, who has access (including the software provider as
data processor), and how to make a subject access request.',
  now()
)
on conflict (org_id, version_number) do nothing;
