// Live balance up to a reference day, reusing the monthly engine. Returns both
// the capped (official / employee-facing) and true (uncapped, manager
// reference) closing minutes, plus the full period rows for display.

import { addDays, daysBetween } from "@/lib/time/london";
import { buildBalances } from "./balanceEngine";
import type { EmployeeCalcInput } from "./balanceEngine";
import type { FlexiBalanceRow } from "./types";

export interface CurrentBalance {
  cappedMinutes: number;
  trueMinutes: number;
  /** The date the balance is computed through (end of yesterday, London). */
  asOf: string;
  rows: FlexiBalanceRow[];
}

/**
 * Live balance as of the end of YESTERDAY (London). Today is in progress and is
 * shown separately (status card), so it does not book a phantom deficit before
 * the day is over. A brand-new employee (started today) has a zero balance.
 */
export function currentBalance(
  input: EmployeeCalcInput,
  todayKey: string,
): CurrentBalance {
  const asOf = addDays(todayKey, -1);

  // No completed days yet (started today or later) → zero balance.
  if (daysBetween(input.employmentStart, asOf) < 0) {
    return { cappedMinutes: 0, trueMinutes: 0, asOf, rows: [] };
  }

  const rows = buildBalances(input, input.employmentStart, asOf);
  const last = rows[rows.length - 1];
  return {
    cappedMinutes: last?.capped_balance_minutes ?? 0,
    trueMinutes: last?.true_balance_minutes ?? 0,
    asOf,
    rows,
  };
}
