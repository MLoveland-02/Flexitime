// Hand-authored domain types for Phase 2.
// TODO (later phase): replace/augment with `supabase gen types typescript`
// output once the project exists, for fully generated row types.

export type UserRole = "employee" | "manager" | "admin" | "superadmin";
export type RequestStatus = "pending" | "approved" | "rejected";
export type TimeEntryType = "normal" | "manual_correction";

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type RotaCycleUnit = "week" | "day";

export interface Organization {
  id: string;
  name: string;
  leave_year_start_month: number;
  leave_year_start_day: number;
  created_at: string;
}

export interface LeaveEntitlement {
  id: string;
  employee_id: string;
  effective_from: string; // date
  annual_hours: number;
  created_at: string;
}

export interface RotaPattern {
  id: string;
  org_id: string;
  name: string;
  cycle_length: number;
  cycle_unit: RotaCycleUnit;
  cycle_anchor_date: string; // date
  active: boolean;
  created_at: string;
}

export interface RotaGroup {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
}

export interface RotaPatternSlot {
  id: string;
  pattern_id: string;
  position: number;
  group_id: string;
}

export interface RotaGroupMember {
  id: string;
  group_id: string;
  employee_id: string;
  effective_from: string; // date
  created_at: string;
}

export interface RotaSlotEffect {
  id: string;
  pattern_id: string;
  day_offset: number;
  kind: string;
  fraction_of_standard: number;
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  org_id: string | null; // null only for a platform superadmin
  manager_id: string | null;
  core_hours_start: string | null;
  core_hours_end: string | null;
  wtr_opted_out: boolean;
  employment_start_date: string;
  employment_end_date: string | null;
  active: boolean;
  must_change_password: boolean;
  created_at: string;
}

export interface EmployeeSchedule {
  id: string;
  employee_id: string;
  effective_from: string; // date
  contracted_hours_per_week: number;
  working_days: Weekday[];
  rota_anchor_saturday: string | null; // date
  created_at: string;
}
