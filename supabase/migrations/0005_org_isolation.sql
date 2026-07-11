-- ============================================================================
-- 0005 — org isolation (CRITICAL, cross-tenant leak fix)
-- ----------------------------------------------------------------------------
-- Migration 0004 added `organization` + `employee.org_id` and scoped the new
-- rota_* tables to it, but the core RLS helpers from 0002 were never made
-- org-aware:
--
--   * auth_is_admin() answers "is this user an admin" for ANY org.
--   * auth_can_access_employee(target) checked self / admin / manager, but NOT
--     that caller and target share an org.
--
-- So once a second organization exists, admin A of Org 1 can read and write
-- Org 2's employees, schedules, time entries, holiday, bookings, corrections,
-- balances, notifications and audit log — every 0002 policy that gated on a
-- bare auth_is_admin() (or the org-blind access predicate) leaks across tenants.
-- This MUST land before org #2 onboarding (Section 5) or day-one is a breach.
--
-- Fix (this migration only touches RLS — no data changes):
--   1. New helper auth_same_org(target): do caller and target share an org?
--   2. auth_can_access_employee(target) additionally requires same-org for the
--      admin/manager branches (self-access is preserved unconditionally, so a
--      superadmin with a null org_id can still read their own row).
--   3. Every 0002/0003 policy gated on a bare auth_is_admin() now also requires
--      same-org. Manager branches already imply same-org (a manager and their
--      report share an org by construction), so only the admin branches change.
--
-- NOTE on nulls: auth_same_org() returns false when either side's org_id is null
-- (a superadmin, Section 5). That is intentional — a superadmin is not a member
-- of any single tenant and performs cross-org provisioning through the
-- service-role client (which bypasses RLS), never through these policies.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. same-org helper. SECURITY DEFINER so it reads `employee` without tripping
--    that table's own RLS (same pattern as the other 0002 helpers).
-- ---------------------------------------------------------------------------
create or replace function auth_same_org(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from employee e1, employee e2
    where e1.id = auth.uid() and e2.id = target and e1.org_id = e2.org_id
  );
$$;

grant execute on function auth_same_org(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Org-scope the workhorse access predicate. Self-access stays unconditional;
--    the admin and manager branches now require sharing an org with the target.
-- ---------------------------------------------------------------------------
create or replace function auth_can_access_employee(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    auth.uid() = target
    or (
      auth_same_org(target)
      and (
        coalesce((select role = 'admin' from employee where id = auth.uid()), false)
        or exists (
          select 1 from employee e
          where e.id = target and e.manager_id = auth.uid()
        )
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 3. Re-gate every bare-admin policy with same-org.
--    (select/insert/update policies that already route through
--     auth_can_access_employee are fixed transitively by step 2.)
-- ---------------------------------------------------------------------------

-- employee — INSERT (0003) and UPDATE. A new employee must be created in the
-- admin's own org; an admin may only update employees who share their org.
drop policy if exists employee_insert on employee;
create policy employee_insert on employee
  for insert with check (auth_is_admin() and org_id = auth_org_id());

drop policy if exists employee_update on employee;
create policy employee_update on employee
  for update using ((auth_is_admin() and auth_same_org(id)) or manager_id = auth.uid())
  with check ((auth_is_admin() and auth_same_org(id)) or manager_id = auth.uid());

-- employee_schedule — manager-of-team OR same-org admin may write.
drop policy if exists schedule_write on employee_schedule;
create policy schedule_write on employee_schedule
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  );

-- time_entry — DELETE (select/insert/update ride auth_can_access_employee).
drop policy if exists time_entry_delete on time_entry;
create policy time_entry_delete on time_entry
  for delete using (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  );

-- holiday_entry — manager-of-team OR same-org admin may write.
drop policy if exists holiday_write on holiday_entry;
create policy holiday_write on holiday_entry
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  );

-- flexi_balance — engine/admin writes, now org-scoped (select rides the predicate).
drop policy if exists balance_write on flexi_balance;
create policy balance_write on flexi_balance
  for all
  using (auth_is_admin() and auth_same_org(employee_id))
  with check (auth_is_admin() and auth_same_org(employee_id));

-- notification — an admin could read EVERY org's notification content via the
-- bare auth_is_admin() branch. Scope it to the recipient's org. (Not in the
-- prompt's enumerated list, but the identical cross-tenant read class, so fixed
-- here too.) Recipients still read their own regardless.
drop policy if exists notification_select on notification;
create policy notification_select on notification
  for select using (
    recipient_id = auth.uid()
    or (auth_is_admin() and auth_same_org(recipient_id))
  );

-- audit_log — an admin could read every org's audit trail. There is no org_id
-- column here, so scope by the actor's org: an in-org action is always logged by
-- an in-org actor. Actors still see their own entries unconditionally.
--   Known limitation: rows whose actor_id was later nulled (actor employee
--   deleted) become admin-invisible. Acceptable given employee deletes are
--   `on delete restrict`/`set null` and pay-adjacent data is never deleted
--   (docs/COMPLIANCE.md §2.3). A denormalized audit_log.org_id is the cleaner
--   long-term fix if audit visibility of orphaned-actor rows is ever required.
drop policy if exists audit_select on audit_log;
create policy audit_select on audit_log
  for select using (
    actor_id = auth.uid()
    or (auth_is_admin() and auth_same_org(actor_id))
  );

-- ============================================================================
-- MANUAL QA (RLS is not exercisable through Vitest — it needs a live Postgres
-- with JWT-scoped roles). Run once against a staging DB after applying 0005:
--
--   1. Seed two orgs:
--        insert into organization (name) values ('Org A'), ('Org B');
--      Create one admin auth user per org (Studio → Authentication), then an
--      employee row for each with role='admin' and the matching org_id, plus a
--      plain employee in each org.
--   2. Sign in as Org A's admin (anon key, real JWT — NOT the service role).
--   3. Confirm cross-tenant reads return ZERO rows:
--        select count(*) from employee       where org_id = '<OrgB id>';   -- expect 0
--        select count(*) from employee_schedule
--          where employee_id = '<OrgB employee>';                          -- expect 0
--        select * from holiday_entry   where employee_id = '<OrgB employee>'; -- 0 rows
--        select * from flexi_balance   where employee_id = '<OrgB employee>'; -- 0 rows
--        select * from notification    where recipient_id = '<OrgB employee>';-- 0 rows
--   4. Confirm cross-tenant writes fail (0 rows affected / RLS violation):
--        update employee set name = 'x' where id = '<OrgB employee>';       -- 0 rows
--        insert into holiday_entry (employee_id, date, logged_by)
--          values ('<OrgB employee>', current_date, auth.uid());           -- denied
--   5. Confirm same-org access still works: Org A admin CAN read/update Org A's
--      employees and see their own audit entries.
-- ============================================================================
