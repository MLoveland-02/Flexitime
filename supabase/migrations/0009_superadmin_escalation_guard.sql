-- ============================================================================
-- 0009 — security-review fixes F1, F2, F4 (2026-07-11 review)
-- ----------------------------------------------------------------------------
-- Closes three isolation/escalation gaps found in docs/SECURITY-REVIEW-2026-07-11:
--
--   F1 (High)  enforce_role_admin_only() only checked whether the ACTOR was an
--              admin, not what role they were assigning. An org admin could run
--              `update employee set role='superadmin' where id=auth.uid()`
--              directly (bypassing the UI's changeRole whitelist) and succeed,
--              gaining the cross-org platform surface. Now: granting or revoking
--              'superadmin' requires an existing superadmin (or the service-role
--              / seed path where auth.uid() is null). Admin<->manager<->employee
--              transitions are unchanged.
--
--   F2 (High)  rota_member_write used a bare auth_is_admin() with no org check
--              (the 0005 sweep fixed the shared helper, not this policy), so any
--              org's admin could write rota membership referencing another org's
--              employees/groups. Now org-scoped on both the employee and group.
--
--   F4 (Medium) The manager branch of schedule_write / holiday_write /
--              time_entry_delete / entitlement_write was not wrapped in
--              auth_same_org, so a cross-org manager_id (settable via the admin
--              actions) granted a cross-tenant "manager" real write access. Now
--              each manager branch requires same-org, AND a new trigger rejects a
--              manager_id whose org differs from the employee's org, so the hole
--              is closed even if a future policy forgets the RLS-side guard.
--
-- RLS-only + trigger changes — no data is modified. Triggers validate future
-- writes only; existing rows (single seeded tenant) already satisfy them.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- F1 — role-change guard now understands the 'superadmin' role.
-- ---------------------------------------------------------------------------
create or replace function enforce_role_admin_only()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_is_superadmin boolean;
begin
  -- Service-role / SQL seed path (auth.uid() is null) is trusted and
  -- unrestricted — this is how the first admin AND the first superadmin are
  -- provisioned (README §Setup / seed.sql). Keep it working untouched.
  if auth.uid() is null then
    return new;
  end if;

  actor_is_superadmin := coalesce(
    (select role = 'superadmin' from employee where id = auth.uid()), false);

  if tg_op = 'INSERT' then
    -- Only a superadmin may create another superadmin (F1).
    if new.role = 'superadmin' and not actor_is_superadmin then
      raise exception 'Only a superadmin may assign the superadmin role'
        using errcode = 'insufficient_privilege';
    end if;
    -- Any non-employee role (manager/admin) still requires admin (or superadmin).
    if new.role <> 'employee' and new.role <> 'superadmin'
       and not auth_is_admin() and not actor_is_superadmin then
      raise exception 'Only admins may assign a manager/admin role'
        using errcode = 'insufficient_privilege';
    end if;

  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      -- Moving a row INTO or OUT OF 'superadmin' requires an existing superadmin
      -- (an org admin can neither mint nor demote a platform superadmin).
      if (new.role = 'superadmin' or old.role = 'superadmin')
         and not actor_is_superadmin then
        raise exception 'Only a superadmin may grant or revoke the superadmin role'
          using errcode = 'insufficient_privilege';
      end if;
      -- All other role changes remain admin-only (unchanged behaviour).
      if new.role <> 'superadmin' and old.role <> 'superadmin'
         and not auth_is_admin() and not actor_is_superadmin then
        raise exception 'Only admins may change an employee role'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- (Trigger employee_role_guard from 0003 already binds this function — no need
--  to recreate it; CREATE OR REPLACE above swaps the body in place.)

-- ---------------------------------------------------------------------------
-- F2 — org-scope the rota_group_member write policy (was bare auth_is_admin()).
-- Both the target employee AND the target group must belong to the admin's org.
-- ---------------------------------------------------------------------------
drop policy if exists rota_member_write on rota_group_member;
create policy rota_member_write on rota_group_member
  for all
  using (
    auth_is_admin()
    and auth_same_org(employee_id)
    and exists (
      select 1 from rota_group g
      where g.id = group_id and g.org_id = auth_org_id()
    )
  )
  with check (
    auth_is_admin()
    and auth_same_org(employee_id)
    and exists (
      select 1 from rota_group g
      where g.id = group_id and g.org_id = auth_org_id()
    )
  );

-- ---------------------------------------------------------------------------
-- F4a — wrap the manager branch of the four team-write policies in
-- auth_same_org(employee_id), matching how auth_can_access_employee already
-- guards its manager branch (0005). Admin branches are unchanged.
-- ---------------------------------------------------------------------------

-- employee_schedule
drop policy if exists schedule_write on employee_schedule;
create policy schedule_write on employee_schedule
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  );

-- holiday_entry
drop policy if exists holiday_write on holiday_entry;
create policy holiday_write on holiday_entry
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  );

-- time_entry (delete)
drop policy if exists time_entry_delete on time_entry;
create policy time_entry_delete on time_entry
  for delete using (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  );

-- leave_entitlement (0007)
drop policy if exists entitlement_write on leave_entitlement;
create policy entitlement_write on leave_entitlement
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or (auth_same_org(employee_id) and exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    ))
  );

-- ---------------------------------------------------------------------------
-- F4b — data-integrity backstop: a manager must share the employee's org.
-- CHECK can't subquery, so use a trigger. Rejects any insert/update that links
-- an employee to a manager in a different org (or an org-less manager). This
-- makes the "manager implies same org" invariant real, so the RLS manager
-- branches above can rely on it.
-- ---------------------------------------------------------------------------
create or replace function enforce_manager_same_org()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  mgr_org uuid;
begin
  if new.manager_id is not null then
    select org_id into mgr_org from employee where id = new.manager_id;
    if mgr_org is distinct from new.org_id then
      raise exception
        'Manager (%) must belong to the same organisation as the employee', new.manager_id
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists employee_manager_same_org on employee;
create trigger employee_manager_same_org
  before insert or update on employee
  for each row execute function enforce_manager_same_org();

-- ============================================================================
-- MANUAL QA (RLS triggers/policies aren't Vitest-testable — run once against a
-- LOCAL/STAGING Postgres with JWT-scoped roles, seeded per the security review
-- Appendix A two-org fixture. NEVER against the pilot org's DB).
--
-- F1: signed in as Org A admin (real JWT, anon key — NOT service role):
--       update employee set role='superadmin' where id = auth.uid();
--     -> expect: ERROR insufficient_privilege (was: succeeds). Role unchanged.
--     Also confirm admin<->manager<->employee changes still work as before, and
--     that the SQL seed path (auth.uid() null) can still create a superadmin.
--
-- F2: as Org A admin, direct call:
--       insert into rota_group_member (group_id, employee_id, effective_from)
--       values ('<OrgB group>', '<OrgB employee>', current_date);
--     -> expect: 0 rows / RLS violation (was: succeeds). Also try an OrgB group
--     with an OrgA employee and vice-versa — all denied.
--
-- F4: as Org A admin:
--       update employee set manager_id='<OrgB user>' where id='<OrgA employee>';
--     -> expect: ERROR check_violation from employee_manager_same_org.
--     To exercise the RLS branch in isolation, temporarily disable the trigger,
--     force a cross-org manager_id, then as that OrgB "manager" attempt
--     insert/update on the OrgA employee's employee_schedule / holiday_entry /
--     leave_entitlement and delete on time_entry -> all denied by the same-org
--     wrap. Re-enable the trigger afterwards.
-- ============================================================================
