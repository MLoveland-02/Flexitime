-- ============================================================================
-- 0006 — forced first-login password change
-- ----------------------------------------------------------------------------
-- When a manager/admin provisions a staff login they set a temporary password
-- (team/admin "add employee" flows). Those users must set their own password on
-- first login before they can use the app — a hard block, no skip.
--
-- This flag drives that block (enforced in src/lib/supabase/middleware.ts): any
-- authenticated user whose must_change_password is true is redirected to
-- /change-password on every request until they set a new password, which flips
-- this back to false.
--
-- Existing users keep the default (false) — they already have working
-- passwords. Users onboarded via Supabase's invite flow (Section 5 superadmin
-- org creation) choose their password during the invite itself, so they are
-- never created with this flag set.
-- ============================================================================

alter table employee
  add column must_change_password boolean not null default false;

comment on column employee.must_change_password is
  'True = user was given a temporary password and must set their own before '
  'using the app (hard block, enforced in middleware). Cleared on first change.';
