-- ============================================================================
-- 0010 — security-review fix F5 (2026-07-11 review): per-org privacy notice
-- ----------------------------------------------------------------------------
-- privacy_notice_version was GLOBAL: no org_id, a globally-unique version_number,
-- and privacy_write gated on a bare auth_is_admin(). Under the 0008 multi-tenant
-- model that meant ANY org's admin controlled the notice EVERY tenant's staff
-- saw, and concurrent publishes across orgs could collide on version_number.
--
-- This migration scopes the notice per organisation:
--   * add org_id (FK -> organization), NOT NULL after backfill;
--   * version_number is now unique PER ORG, not globally;
--   * privacy_write requires org_id = auth_org_id() (an admin can only write
--     their own org's notice);
--   * privacy_select still lets ANON read (the public /privacy-notice page is
--     linked pre-login and a privacy notice is a public document — not a tenant
--     secret), but an AUTHENTICATED user only sees their own org's versions, so
--     the app never shows staff another tenant's notice.
--
-- Backfill: the pilot is single-tenant, so every existing (global) notice is
-- attributed to the oldest organisation (the seeded pilot tenant, DMBC). If no
-- notices exist yet this is a no-op.
-- ============================================================================

-- 1. Add the column, nullable, so the backfill can run.
alter table privacy_notice_version
  add column if not exists org_id uuid references organization (id) on delete cascade;

-- 2. Backfill existing global rows to the oldest org (the pilot tenant).
update privacy_notice_version
  set org_id = (select id from organization order by created_at asc, name asc limit 1)
  where org_id is null;

-- 3. Now enforce NOT NULL (safe: single-tenant backfill covered every row, and
--    there is always at least one organization post-0004).
alter table privacy_notice_version
  alter column org_id set not null;

-- 4. version_number was globally unique — make it unique PER ORG instead.
alter table privacy_notice_version
  drop constraint if exists privacy_notice_version_version_number_key;
alter table privacy_notice_version
  add constraint privacy_notice_version_org_version_key unique (org_id, version_number);

create index if not exists privacy_notice_version_org
  on privacy_notice_version (org_id, effective_from desc);

-- 5. Re-scope RLS.
-- SELECT: anon (pre-login public page) may read any org's notice — a privacy
--         notice is a public document, not a secret — but an authenticated user
--         is confined to their own org's versions.
drop policy if exists privacy_select on privacy_notice_version;
create policy privacy_select on privacy_notice_version
  for select
  using (auth.uid() is null or org_id = auth_org_id());

-- WRITE: an admin may only publish/modify their OWN org's notice.
drop policy if exists privacy_write on privacy_notice_version;
create policy privacy_write on privacy_notice_version
  for all
  using (auth_is_admin() and org_id = auth_org_id())
  with check (auth_is_admin() and org_id = auth_org_id());

-- ============================================================================
-- MANUAL QA (run against LOCAL/STAGING, seeded per security-review Appendix A):
--   * As Org A admin, publish a notice -> row gets org_id = Org A. As Org B
--     admin, publish -> version_number may reuse 1 (unique is per-org now).
--   * As Org A admin, attempt to update/insert a row with org_id = Org B ->
--     denied by privacy_write with-check.
--   * Signed in as Org A staff, select from privacy_notice_version -> only Org A
--     rows. Signed out (anon) -> can still read (public page works).
-- ============================================================================
