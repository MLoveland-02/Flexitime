-- ============================================================================
-- 0004 — Config-driven rota engine
-- ----------------------------------------------------------------------------
-- Generalises the hardcoded 5-week weekend rota (src/domain/rota/rotaPattern.ts)
-- into a data model so different orgs can run different rotation patterns with
-- no per-client code:
--
--   organization        one row per tenant.
--   rota_pattern        a cyclic rotation: cycle_length × cycle_unit, anchored
--                       at cycle_anchor_date.
--   rota_group          a named set of employees that take turns (e.g. the five
--                       weekend teams).
--   rota_pattern_slot   position-in-cycle -> which group is "on" that period.
--   rota_group_member   effective-dated employee -> group mapping (mirrors the
--                       employee_schedule forward-only convention).
--   rota_slot_effect    what "being on" does to a day's contracted target, keyed
--                       by day_offset within the active period, as a fraction of
--                       the employee's standard daily target.
--
-- TRANSITION: employee_schedule.rota_anchor_saturday and the isolated
-- rotaPattern.ts module are LEFT IN PLACE this pass (they remain the live path
-- for contracted-target calc). This migration lands the config model, seeds the
-- DMBC 5-week weekend rota as the first pattern, and backfills group membership
-- from existing anchors. The engine (src/domain/rota/rotaEngine.ts) is validated
-- against the known-correct pattern by tests/rotaEngine.test.ts before any
-- consumer cutover.
--
-- All day arithmetic on the pattern is done in Europe/London in the app layer;
-- cycle_anchor_date is a plain calendar date (spec §6).
-- ============================================================================

create type rota_cycle_unit as enum ('week', 'day');

-- ---------------------------------------------------------------------------
-- organization — one row per tenant. employee.org_id scopes every rota row.
-- ---------------------------------------------------------------------------
create table organization (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  created_at timestamptz not null default now()
);

-- Every employee belongs to exactly one org. Added nullable, backfilled to the
-- single existing tenant below, then made NOT NULL.
alter table employee
  add column org_id uuid references organization (id) on delete restrict;

-- ---------------------------------------------------------------------------
-- rota_pattern — a cyclic rotation owned by one org.
-- ---------------------------------------------------------------------------
create table rota_pattern (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organization (id) on delete cascade,
  name              text not null,
  cycle_length      integer not null check (cycle_length >= 1),
  cycle_unit        rota_cycle_unit not null,
  -- The date at which cycle position 0 begins. For week-unit patterns this is
  -- the first day of period 0 (DMBC: a rota Saturday, so periods run Sat→Fri
  -- and the compensating Tuesday lands at day_offset 3).
  cycle_anchor_date date not null,
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (org_id, name)
);

-- ---------------------------------------------------------------------------
-- rota_group — a named set of employees that take turns within a pattern's org.
-- ---------------------------------------------------------------------------
create table rota_group (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organization (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

-- ---------------------------------------------------------------------------
-- rota_pattern_slot — position in the cycle -> the group scheduled that period.
-- position is 0-based, 0 <= position < pattern.cycle_length (enforced in app;
-- a plain check can't reference the parent row's cycle_length).
-- ---------------------------------------------------------------------------
create table rota_pattern_slot (
  id         uuid primary key default gen_random_uuid(),
  pattern_id uuid not null references rota_pattern (id) on delete cascade,
  position   integer not null check (position >= 0),
  group_id   uuid not null references rota_group (id) on delete restrict,
  unique (pattern_id, position)
);

-- ---------------------------------------------------------------------------
-- rota_group_member — effective-dated employee -> group. The membership in
-- effect on date D is the row with the greatest effective_from <= D. New
-- membership = insert a future-dated row (forward-only, mirrors schedule).
-- ---------------------------------------------------------------------------
create table rota_group_member (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references rota_group (id) on delete cascade,
  employee_id    uuid not null references employee (id) on delete cascade,
  effective_from date not null,
  created_at     timestamptz not null default now(),
  unique (group_id, employee_id, effective_from)
);

create index rota_group_member_lookup
  on rota_group_member (employee_id, effective_from desc);

-- ---------------------------------------------------------------------------
-- rota_slot_effect — what "being the on-duty group this period" does to a day's
-- contracted target, keyed by day_offset within the active period. The override
-- minutes = fraction_of_standard × the employee's standard daily target, so the
-- same config scales across full- and part-timers. A day_offset with no row =
-- no override (standard weekday logic applies). Defined once per pattern (every
-- group behaves identically on its turn).
-- ---------------------------------------------------------------------------
create table rota_slot_effect (
  id                  uuid primary key default gen_random_uuid(),
  pattern_id          uuid not null references rota_pattern (id) on delete cascade,
  day_offset          integer not null check (day_offset >= 0),
  -- Stable label surfaced to the UI/calendar, e.g. 'rota_saturday'.
  kind                text not null,
  fraction_of_standard numeric(4, 3) not null check (fraction_of_standard >= 0),
  unique (pattern_id, day_offset)
);

-- ---------------------------------------------------------------------------
-- Seed the single existing tenant + the DMBC 5-week weekend rota, and backfill
-- group membership from existing rota_anchor_saturday values. A group's slot
-- position is derived from how many whole weeks its anchor sits from the pattern
-- anchor, mod 5 (both endpoints are Saturdays, so the gap is always a multiple
-- of 7 and integer division is exact).
-- ---------------------------------------------------------------------------
with org as (
  insert into organization (name)
  values ('Doncaster Metropolitan Borough Council')
  returning id
),
emp as (
  update employee set org_id = (select id from org)
  where org_id is null
  returning 1
),
pat as (
  insert into rota_pattern (org_id, name, cycle_length, cycle_unit, cycle_anchor_date, active)
  select id, '5-Week Weekend Rota', 5, 'week', date '2026-07-11', true from org
  returning id
),
grp as (
  insert into rota_group (org_id, name)
  select (select id from org), 'Weekend Team ' || chr(65 + gs)
  from generate_series(0, 4) as gs
  returning id, name
),
slotmap as (
  -- Recover 0-based position from the trailing A–E in the group name.
  select id as group_id, ascii(right(name, 1)) - 65 as position from grp
),
slots as (
  insert into rota_pattern_slot (pattern_id, position, group_id)
  select (select id from pat), position, group_id from slotmap
  returning 1
),
effects as (
  insert into rota_slot_effect (pattern_id, day_offset, kind, fraction_of_standard)
  values
    ((select id from pat), 0, 'rota_saturday', 0.5),
    ((select id from pat), 1, 'rota_sunday',   0.5),
    ((select id from pat), 3, 'comp_tuesday',  0.0)
  returning 1
)
insert into rota_group_member (group_id, employee_id, effective_from)
select sm.group_id, es.employee_id, es.effective_from
from employee_schedule es
join slotmap sm
  on sm.position = (((((es.rota_anchor_saturday - date '2026-07-11') / 7) % 5) + 5) % 5)
where es.rota_anchor_saturday is not null;

alter table employee alter column org_id set not null;

-- ---------------------------------------------------------------------------
-- RLS — org-scoped read; admin (in-org) write. Mirrors 0002 conventions.
-- ---------------------------------------------------------------------------
create or replace function auth_org_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select org_id from employee where id = auth.uid();
$$;

grant execute on function auth_org_id() to authenticated;

alter table organization      enable row level security;
alter table rota_pattern      enable row level security;
alter table rota_group        enable row level security;
alter table rota_pattern_slot enable row level security;
alter table rota_group_member enable row level security;
alter table rota_slot_effect  enable row level security;

-- organization — a user sees their own org; only admins edit it.
create policy organization_select on organization
  for select using (id = auth_org_id());
create policy organization_write on organization
  for all using (auth_is_admin() and id = auth_org_id())
  with check (auth_is_admin() and id = auth_org_id());

-- rota_pattern / rota_group — readable within the org; admin (in-org) writes.
create policy rota_pattern_select on rota_pattern
  for select using (org_id = auth_org_id());
create policy rota_pattern_write on rota_pattern
  for all using (auth_is_admin() and org_id = auth_org_id())
  with check (auth_is_admin() and org_id = auth_org_id());

create policy rota_group_select on rota_group
  for select using (org_id = auth_org_id());
create policy rota_group_write on rota_group
  for all using (auth_is_admin() and org_id = auth_org_id())
  with check (auth_is_admin() and org_id = auth_org_id());

-- slots / effects — org derived through the parent pattern.
create policy rota_slot_select on rota_pattern_slot
  for select using (exists (
    select 1 from rota_pattern p
    where p.id = pattern_id and p.org_id = auth_org_id()
  ));
create policy rota_slot_write on rota_pattern_slot
  for all using (auth_is_admin() and exists (
    select 1 from rota_pattern p where p.id = pattern_id and p.org_id = auth_org_id()
  ))
  with check (auth_is_admin() and exists (
    select 1 from rota_pattern p where p.id = pattern_id and p.org_id = auth_org_id()
  ));

create policy rota_effect_select on rota_slot_effect
  for select using (exists (
    select 1 from rota_pattern p
    where p.id = pattern_id and p.org_id = auth_org_id()
  ));
create policy rota_effect_write on rota_slot_effect
  for all using (auth_is_admin() and exists (
    select 1 from rota_pattern p where p.id = pattern_id and p.org_id = auth_org_id()
  ))
  with check (auth_is_admin() and exists (
    select 1 from rota_pattern p where p.id = pattern_id and p.org_id = auth_org_id()
  ));

-- rota_group_member — an employee sees memberships they can access (own / team /
-- admin); only admins write. Reuses the 0002 access predicate.
create policy rota_member_select on rota_group_member
  for select using (auth_can_access_employee(employee_id));
create policy rota_member_write on rota_group_member
  for all using (auth_is_admin()) with check (auth_is_admin());
