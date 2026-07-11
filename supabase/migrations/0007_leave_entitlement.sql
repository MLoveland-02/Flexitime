-- ============================================================================
-- 0007 — leave entitlement model + org leave-year config
-- ----------------------------------------------------------------------------
-- Until now holiday_entry was just a per-day flag; there was no entitlement
-- model. This adds:
--
--   * organization.leave_year_start_{month,day} — the employer's leave-year
--     convention (e.g. 1 January or 1 April). Used to bound "this leave year"
--     for the remaining-balance calc and by the CSV import / superadmin flows.
--   * leave_entitlement — an effective-dated table (mirrors employee_schedule's
--     forward-only convention). annual_hours is the FULL-TIME-EQUIVALENT figure;
--     actual entitlement is pro-rated at READ time against the employee's
--     contracted hours and employment dates (src/domain/leave/entitlement.ts),
--     so it stays correct when someone's contracted hours change mid-year. We
--     deliberately do NOT store a pre-prorated number.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Leave-year start for each org. Stored as month + day so "1 April" survives
-- year changes. Default 1 January; superadmin sets it per org at creation.
-- ---------------------------------------------------------------------------
alter table organization
  add column leave_year_start_month smallint not null default 1
    check (leave_year_start_month between 1 and 12),
  add column leave_year_start_day smallint not null default 1
    check (leave_year_start_day between 1 and 31);

comment on column organization.leave_year_start_month is
  'Leave-year start month (1-12). With leave_year_start_day, defines the annual '
  'leave period, e.g. 4/1 = 1 April–31 March.';

-- ---------------------------------------------------------------------------
-- leave_entitlement — effective-dated FTE annual hours.
-- ---------------------------------------------------------------------------
create table leave_entitlement (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references employee (id) on delete cascade,
  -- Leave-year start this entitlement applies from (forward-only, like schedule).
  effective_from date not null,
  -- FULL-TIME-equivalent hours per leave year; pro-rated at read time.
  annual_hours   numeric(6, 2) not null check (annual_hours >= 0),
  created_at     timestamptz not null default now(),
  unique (employee_id, effective_from)
);

create index leave_entitlement_lookup
  on leave_entitlement (employee_id, effective_from desc);

-- ---------------------------------------------------------------------------
-- RLS — same shape as employee_schedule (select via the org-scoped access
-- predicate; write for a manager's team or a same-org admin — cf. 0005).
-- ---------------------------------------------------------------------------
alter table leave_entitlement enable row level security;

create policy entitlement_select on leave_entitlement
  for select using (auth_can_access_employee(employee_id));

create policy entitlement_write on leave_entitlement
  for all
  using (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  )
  with check (
    (auth_is_admin() and auth_same_org(employee_id))
    or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
  );
