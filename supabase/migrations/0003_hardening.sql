-- ============================================================================
-- 0003 — security & integrity hardening (post-audit)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- S1/S3: audit_log and notification are written ONLY by server actions running
-- with the service role. Remove the permissive client-insert policies so a
-- normal authenticated user can no longer forge an audit entry (with any
-- actor_id) or spoof a notification to any recipient. Service role bypasses RLS,
-- so server-side writeAudit()/notify() continue to work.
-- ---------------------------------------------------------------------------
drop policy if exists audit_insert on audit_log;
drop policy if exists notification_insert on notification;

-- ---------------------------------------------------------------------------
-- S2: employee INSERTs are admin-only. Managers add staff through a server
-- action that runs with the service role (bypasses RLS), so they don't need a
-- direct client-insert path — removing it closes a crafted-insert escalation.
-- ---------------------------------------------------------------------------
drop policy if exists employee_insert on employee;
create policy employee_insert on employee
  for insert with check (auth_is_admin());

-- S2: role changes are admin-only, enforced by trigger (RLS can't do per-column
-- checks). A non-admin acting through their own session (auth.uid() set) cannot
-- assign or change a role to anything but 'employee'. Service-role server
-- actions (auth.uid() IS NULL) are trusted and unaffected — that's how the
-- first admin is seeded and how addEmployee/addEmployeeAdmin provision staff.
create or replace function enforce_role_admin_only()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.role <> 'employee' and auth.uid() is not null and not auth_is_admin() then
      raise exception 'Only admins may assign a manager/admin role'
        using errcode = 'insufficient_privilege';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role and auth.uid() is not null and not auth_is_admin() then
      raise exception 'Only admins may change an employee role'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists employee_role_guard on employee;
create trigger employee_role_guard
  before insert or update on employee
  for each row execute function enforce_role_admin_only();

-- ---------------------------------------------------------------------------
-- I1: at most ONE open session (clock_out_at IS NULL) per employee. Makes the
-- double clock-in race impossible at the database level — a second concurrent
-- clock-in violates this partial unique index and fails.
-- ---------------------------------------------------------------------------
create unique index if not exists one_open_session_per_employee
  on time_entry (employee_id)
  where clock_out_at is null;
