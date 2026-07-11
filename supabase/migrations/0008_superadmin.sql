-- ============================================================================
-- 0008 — superadmin (platform role) + multi-org onboarding
-- ----------------------------------------------------------------------------
-- Adds a platform-level 'superadmin' role that is NOT scoped to any single org
-- (its employee.org_id is null). Superadmins create organizations and invite
-- each new org's first admin (src/app/superadmin). This is the feature that
-- turns "one tenant with unused columns" into "multiple real tenants", so it
-- ships only AFTER the org-isolation fix (0005) — any RLS gap there becomes a
-- real incident here.
--
-- Out of scope (Option A, flagged so it isn't half-built): billing, public
-- signup, plan tiers, per-org branding/subdomain.
-- ============================================================================

-- New enum value. Compared via role::text elsewhere in this file so we don't
-- trip Postgres' "unsafe use of a new enum value in the same transaction" rule.
alter type user_role add value if not exists 'superadmin';

-- org_id may be null ONLY for a superadmin (who belongs to no single tenant).
-- Everyone else must still have an org.
alter table employee alter column org_id drop not null;
alter table employee
  add constraint employee_org_required_unless_superadmin
  check (role::text = 'superadmin' or org_id is not null);

comment on constraint employee_org_required_unless_superadmin on employee is
  'Only a platform superadmin may have a null org_id; every tenant user has one.';
