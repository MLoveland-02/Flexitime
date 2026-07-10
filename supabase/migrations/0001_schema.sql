-- ============================================================================
-- Flexitime Tracking System — 0001 schema
-- ----------------------------------------------------------------------------
-- Core data model (spec Section 5), refined during Phase 2:
--   * EmployeeSchedule added as an effective-dated table so that the two
--     pay-affecting, time-varying attributes (contracted hours, working days)
--     and the rota anchor can change WITHOUT rewriting locked historical days.
--     Confirmed decisions: rota-anchor change = lock history / forward-only;
--     shift-pattern change = forward-only (spec Section 1 & Section 8 #1).
--   * capped_balance_minutes only diverges from true_balance_minutes on the
--     CREDIT side — deficits carry in full (confirmed: no deficit limit).
--   * Cap period = calendar month, boundaries computed Europe/London in app.
--
-- All timestamps are stored in UTC (timestamptz). Day/week/month boundaries
-- for balance calc, rota pattern and WTR average are computed in Europe/London
-- in the application layer (spec Section 6).
-- ============================================================================

-- gen_random_uuid() is provided by pgcrypto, enabled by default on Supabase.
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type user_role as enum ('employee', 'manager', 'admin');
create type time_entry_type as enum ('normal', 'manual_correction');
create type request_status as enum ('pending', 'approved', 'rejected');
create type notification_type as enum (
  'correction_approved',
  'correction_rejected',
  'booking_approved',
  'booking_rejected',
  'new_correction_pending',
  'new_booking_pending'
);

-- ---------------------------------------------------------------------------
-- Employee — identity, role, and live-evaluated (non-historical) attributes.
-- id mirrors auth.users(id): every user (employee/manager/admin) authenticates
-- via Supabase Auth with their own individual login (spec Section 1).
--
-- Attributes that must lock history when changed live in employee_schedule,
-- NOT here. Attributes here (core hours, WTR opt-out, manager) are evaluated
-- live and do not retro-alter already-calculated balances.
-- ---------------------------------------------------------------------------
create table employee (
  id                    uuid primary key references auth.users (id) on delete restrict,
  name                  text not null,
  email                 text not null unique,
  role                  user_role not null default 'employee',
  manager_id            uuid references employee (id) on delete set null,
  -- Optional per-employee core hours window (informational breach flag only).
  core_hours_start      time,
  core_hours_end        time,
  -- WTR 48-hour opt-out: opted-out employees are excluded from the WTR flag.
  wtr_opted_out         boolean not null default false,
  employment_start_date date not null,
  -- When set, the employee is a leaver: their FlexiBalance freezes (read-only)
  -- and no further calculation runs against it (spec Section 1 & 5).
  employment_end_date   date,
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  constraint core_hours_both_or_neither
    check ((core_hours_start is null) = (core_hours_end is null))
);

comment on table employee is
  'One row per user. Managers/Admin are employees with role set accordingly.';
comment on column employee.manager_id is
  'Team is defined by this link. Managers see their reports; Admin sees all.';

-- ---------------------------------------------------------------------------
-- EmployeeSchedule — effective-dated pay-affecting schedule (Phase-2 refinement).
-- The schedule in effect for a given date D is the row with the greatest
-- effective_from <= D. Editing a schedule = inserting a new row with a future
-- effective_from; past days keep the row that was in effect at the time, so
-- history stays locked (forward-only changes).
--
-- daily contracted target (standard day) =
--   contracted_hours_per_week / array_length(working_days, 1)
-- Rota adjustments (Sat/Sun 3.7h, compensating Tue 0h) are derived on the fly
-- from rota_anchor_saturday by the isolated rota module — never stored per day.
-- ---------------------------------------------------------------------------
create table employee_schedule (
  id                        uuid primary key default gen_random_uuid(),
  employee_id               uuid not null references employee (id) on delete cascade,
  effective_from            date not null,
  contracted_hours_per_week numeric(5, 2) not null check (contracted_hours_per_week >= 0),
  -- Lowercase weekday keys, e.g. '{mon,tue,wed,thu,fri}'. Default full-time Mon–Fri.
  working_days              text[] not null default '{mon,tue,wed,thu,fri}',
  -- One known "rota Saturday"; null = employee is not on the 5-week rota.
  rota_anchor_saturday      date,
  created_at                timestamptz not null default now(),
  unique (employee_id, effective_from),
  constraint working_days_nonempty check (array_length(working_days, 1) >= 1),
  constraint working_days_valid check (
    working_days <@ array['mon','tue','wed','thu','fri','sat','sun']::text[]
  ),
  -- rota_anchor_saturday, if set, must actually be a Saturday (Europe/London
  -- has no DST ambiguity for a date's weekday). 6 = Saturday in ISODOW.
  constraint rota_anchor_is_saturday check (
    rota_anchor_saturday is null
    or extract(isodow from rota_anchor_saturday) = 6
  )
);

create index employee_schedule_lookup
  on employee_schedule (employee_id, effective_from desc);

-- ---------------------------------------------------------------------------
-- TimeEntry — a clock-in/out pair. clock_out_at null = open session.
-- Breaks (incl. lunch) are manually clocked as separate entries — no auto
-- deduction — but break_minutes is retained for corrections that fold a break
-- into an entry. is_backdated flags employee self-logged past entries.
-- The 28-day backdating limit is enforced in the app AND by a trigger below.
-- ---------------------------------------------------------------------------
create table time_entry (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references employee (id) on delete cascade,
  clock_in_at   timestamptz not null,
  clock_out_at  timestamptz,
  break_minutes integer not null default 0 check (break_minutes >= 0),
  entry_type    time_entry_type not null default 'normal',
  is_backdated  boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint clock_out_after_in
    check (clock_out_at is null or clock_out_at > clock_in_at)
);

create index time_entry_employee_day on time_entry (employee_id, clock_in_at);

-- Reject backdated entries older than 28 days at insert time (defence in depth;
-- the form rejects first and routes older cases to a manual correction).
create or replace function enforce_backdating_window()
returns trigger
language plpgsql
as $$
begin
  if new.is_backdated
     and new.clock_in_at < (new.created_at - interval '28 days') then
    raise exception
      'Backdated entries are limited to 28 days; route older cases to a manual correction.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger time_entry_backdating_window
  before insert on time_entry
  for each row execute function enforce_backdating_window();

-- ---------------------------------------------------------------------------
-- HolidayEntry — a day marked as holiday for an employee, logged by a manager.
-- Excluded from that day's flexi calc (a flag, not leave-entitlement tracking).
-- ---------------------------------------------------------------------------
create table holiday_entry (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employee (id) on delete cascade,
  date        date not null,
  logged_by   uuid not null references employee (id) on delete restrict,
  created_at  timestamptz not null default now(),
  unique (employee_id, date)
);

-- ---------------------------------------------------------------------------
-- FlexiBooking — request to book future flexi (full or partial day).
-- Submitted regardless of current balance; a manager approves/rejects.
-- Once approved, it offsets that date's contracted hours by hours_requested.
-- ---------------------------------------------------------------------------
create table flexi_booking (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employee (id) on delete cascade,
  date            date not null,
  hours_requested numeric(4, 2) not null check (hours_requested > 0),
  status          request_status not null default 'pending',
  requested_at    timestamptz not null default now(),
  reviewed_by     uuid references employee (id) on delete set null,
  reviewed_at     timestamptz
);

create index flexi_booking_employee on flexi_booking (employee_id, date);
create index flexi_booking_pending on flexi_booking (status) where status = 'pending';

-- ---------------------------------------------------------------------------
-- CorrectionRequest — request to edit an EXISTING entry (distinct from a
-- backdated new entry). Goes through manager approval; on decision an audit
-- log entry is written automatically (app layer).
-- ---------------------------------------------------------------------------
create table correction_request (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references employee (id) on delete cascade,
  time_entry_id    uuid references time_entry (id) on delete set null,
  requested_change jsonb not null,
  reason           text not null,
  status           request_status not null default 'pending',
  reviewed_by      uuid references employee (id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index correction_request_employee on correction_request (employee_id);
create index correction_request_pending on correction_request (status) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Notification — in-app only (no email). Surfaces approvals/rejections to
-- employees and pending reviews to managers.
-- ---------------------------------------------------------------------------
create table notification (
  id                  uuid primary key default gen_random_uuid(),
  recipient_id        uuid not null references employee (id) on delete cascade,
  type                notification_type not null,
  related_entity_type text,
  related_entity_id   uuid,
  message             text not null,
  read                boolean not null default false,
  created_at          timestamptz not null default now()
);

create index notification_recipient on notification (recipient_id, read, created_at desc);

-- ---------------------------------------------------------------------------
-- FlexiBalance — one row per employee per calendar-month period.
--   true_balance_minutes  : uncapped running total (manager reference record).
--   capped_balance_minutes: what carries forward / what the employee sees.
--                           Diverges from true only on the CREDIT side (>+600).
--   Deficits carry in full (no deficit limit — confirmed decision).
-- Frozen once employment_end_date is set (enforced in the balance engine).
-- ---------------------------------------------------------------------------
create table flexi_balance (
  id                     uuid primary key default gen_random_uuid(),
  employee_id            uuid not null references employee (id) on delete cascade,
  period_start           date not null,
  period_end             date not null,
  contracted_minutes     integer not null default 0,
  worked_minutes         integer not null default 0,
  true_balance_minutes   integer not null default 0,
  -- Credit cap = 10h = 600 minutes; no floor (deficits carry in full).
  capped_balance_minutes integer not null default 0,
  carried_over_minutes   integer not null default 0,
  closing_balance_minutes integer not null default 0,
  updated_at             timestamptz not null default now(),
  unique (employee_id, period_start),
  constraint period_order check (period_end >= period_start)
);

create index flexi_balance_employee on flexi_balance (employee_id, period_start);

-- ---------------------------------------------------------------------------
-- AuditLog — immutable trail of every correction/administrative change.
-- Records who, when, old value, new value, and a required reason (Section 2.6).
-- ---------------------------------------------------------------------------
create table audit_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references employee (id) on delete set null,
  action      text not null,
  target_type text not null,
  target_id   uuid,
  old_value   jsonb,
  new_value   jsonb,
  reason      text,
  created_at  timestamptz not null default now()
);

create index audit_log_target on audit_log (target_type, target_id);
create index audit_log_actor on audit_log (actor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- PrivacyNoticeVersion — versioned staff privacy notice so the employer can
-- prove which version was live at any time (Section 2.1 / 4).
-- ---------------------------------------------------------------------------
create table privacy_notice_version (
  id             uuid primary key default gen_random_uuid(),
  version_number integer not null unique,
  content        text not null,
  effective_from timestamptz not null,
  created_at     timestamptz not null default now()
);
