-- ============================================================================
-- Flexitime Tracking System — 0002 Row-Level Security
-- ----------------------------------------------------------------------------
-- Role-based access control (spec Section 2.7 / Section 3):
--   employee : own data only
--   manager  : own data + their team (employee.manager_id = manager)
--   admin    : company-wide
--
-- Helper functions are SECURITY DEFINER so they read `employee` WITHOUT
-- triggering RLS on that table — this is what prevents infinite recursion in
-- the employee-table policies (a well-known Supabase footgun).
--
-- NOTE: the service-role key bypasses RLS entirely and is used server-side for
-- admin-only company/SAR exports and the balance engine writes.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create or replace function auth_role()
returns user_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from employee where id = auth.uid();
$$;

create or replace function auth_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select role = 'admin' from employee where id = auth.uid()), false);
$$;

-- True when the caller is admin, is the given employee, or is that employee's
-- manager. This is the workhorse predicate for "can I touch this employee's data".
create or replace function auth_can_access_employee(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    auth.uid() = target
    or coalesce((select role = 'admin' from employee where id = auth.uid()), false)
    or exists (
      select 1 from employee e
      where e.id = target and e.manager_id = auth.uid()
    );
$$;

grant execute on function auth_role() to authenticated;
grant execute on function auth_is_admin() to authenticated;
grant execute on function auth_can_access_employee(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS on every table (deny-by-default until a policy allows).
-- ---------------------------------------------------------------------------
alter table employee               enable row level security;
alter table employee_schedule      enable row level security;
alter table time_entry             enable row level security;
alter table holiday_entry          enable row level security;
alter table flexi_booking          enable row level security;
alter table correction_request     enable row level security;
alter table notification           enable row level security;
alter table flexi_balance          enable row level security;
alter table audit_log              enable row level security;
alter table privacy_notice_version enable row level security;

-- ---------------------------------------------------------------------------
-- employee
-- ---------------------------------------------------------------------------
create policy employee_select on employee
  for select using (auth_can_access_employee(id));

-- Managers manage their own team; admins manage everyone. Role escalation
-- (e.g. a manager granting admin) is prevented in the app layer's admin panel.
create policy employee_insert on employee
  for insert with check (auth_is_admin() or manager_id = auth.uid());

create policy employee_update on employee
  for update using (auth_is_admin() or manager_id = auth.uid())
  with check (auth_is_admin() or manager_id = auth.uid());

-- ---------------------------------------------------------------------------
-- employee_schedule — employees may read their own; only manager/admin write.
-- ---------------------------------------------------------------------------
create policy schedule_select on employee_schedule
  for select using (auth_can_access_employee(employee_id));

create policy schedule_write on employee_schedule
  for all
  using (auth_is_admin() or exists (
    select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
  ))
  with check (auth_is_admin() or exists (
    select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- time_entry — employee clocks own entries; manager/admin can also edit team.
-- ---------------------------------------------------------------------------
create policy time_entry_select on time_entry
  for select using (auth_can_access_employee(employee_id));

create policy time_entry_insert on time_entry
  for insert with check (auth_can_access_employee(employee_id));

create policy time_entry_update on time_entry
  for update using (auth_can_access_employee(employee_id))
  with check (auth_can_access_employee(employee_id));

create policy time_entry_delete on time_entry
  for delete using (
    auth_is_admin() or exists (
      select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- holiday_entry — logged by managers; visible to employee + manager + admin.
-- ---------------------------------------------------------------------------
create policy holiday_select on holiday_entry
  for select using (auth_can_access_employee(employee_id));

create policy holiday_write on holiday_entry
  for all
  using (auth_is_admin() or exists (
    select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
  ))
  with check (auth_is_admin() or exists (
    select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- flexi_booking — employee requests; manager/admin approve/reject.
-- ---------------------------------------------------------------------------
create policy booking_select on flexi_booking
  for select using (auth_can_access_employee(employee_id));

create policy booking_insert on flexi_booking
  for insert with check (auth_can_access_employee(employee_id));

create policy booking_update on flexi_booking
  for update using (auth_can_access_employee(employee_id))
  with check (auth_can_access_employee(employee_id));

-- ---------------------------------------------------------------------------
-- correction_request — employee submits; manager/admin review.
-- ---------------------------------------------------------------------------
create policy correction_select on correction_request
  for select using (auth_can_access_employee(employee_id));

create policy correction_insert on correction_request
  for insert with check (auth_can_access_employee(employee_id));

create policy correction_update on correction_request
  for update using (auth_can_access_employee(employee_id))
  with check (auth_can_access_employee(employee_id));

-- ---------------------------------------------------------------------------
-- notification — recipient reads/updates own; content is app-controlled.
-- ---------------------------------------------------------------------------
create policy notification_select on notification
  for select using (recipient_id = auth.uid() or auth_is_admin());

create policy notification_update on notification
  for update using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- Any authenticated user may create a notification (server actions target the
-- correct recipient; select/update remain locked to the recipient).
create policy notification_insert on notification
  for insert with check (auth.uid() is not null);

-- ---------------------------------------------------------------------------
-- flexi_balance — read by employee/manager/admin; writes are engine/admin only.
-- The balance engine runs server-side with the service role (bypasses RLS).
-- ---------------------------------------------------------------------------
create policy balance_select on flexi_balance
  for select using (auth_can_access_employee(employee_id));

create policy balance_write on flexi_balance
  for all using (auth_is_admin()) with check (auth_is_admin());

-- ---------------------------------------------------------------------------
-- audit_log — admin reads all; actors can see their own actions. Immutable:
-- no update/delete policies exist, so those are denied for everyone (service
-- role aside). Inserts are written by app server actions.
-- ---------------------------------------------------------------------------
create policy audit_select on audit_log
  for select using (auth_is_admin() or actor_id = auth.uid());

create policy audit_insert on audit_log
  for insert with check (auth.uid() is not null);

-- ---------------------------------------------------------------------------
-- privacy_notice_version — readable by anyone (linked from login), incl. anon;
-- only admins manage the text/versioning.
-- ---------------------------------------------------------------------------
create policy privacy_select on privacy_notice_version
  for select using (true);

create policy privacy_write on privacy_notice_version
  for all using (auth_is_admin()) with check (auth_is_admin());
