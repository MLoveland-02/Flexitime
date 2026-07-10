import type { Weekday } from "@/types/models";

/** Effective-dated schedule as the engine needs it (date keys as strings). */
export interface DomainSchedule {
  effective_from: string; // 'YYYY-MM-DD'
  contracted_hours_per_week: number;
  working_days: Weekday[];
  rota_anchor_saturday: string | null;
}

/** Worked minutes + holiday flag for a single day. */
export interface DayFact {
  workedMinutes: number;
  isHoliday: boolean;
}

/** A closed monthly flexi-balance period (minutes). Mirrors the DB row. */
export interface FlexiBalanceRow {
  period_start: string;
  period_end: string;
  contracted_minutes: number;
  worked_minutes: number;
  true_balance_minutes: number; // never-capped running total (manager reference)
  capped_balance_minutes: number; // working balance THIS period; may exceed +600 within a month
  carried_over_minutes: number; // capped balance carried IN from previous period
  closing_balance_minutes: number; // carried OUT to next period (credit-capped +600, no deficit floor)
}

/** The credit carry-over cap: +10 hours = 600 minutes. No deficit floor. */
export const CREDIT_CAP_MINUTES = 600;
