// Shared test fixture: the DMBC 5-week weekend rota expressed as engine config
// (a literal encoding of what migration 0004 seeds), plus helpers to build a
// RotaContext for an employee in a given group. Anchor '2026-07-11' matches the
// rota Saturday the legacy anchor tests used, so group A ≡ an employee whose old
// rota_anchor_saturday was that date.

import { buildRotaPatternConfig } from "@/domain/rota/rotaEngine";
import type { RotaContext } from "@/domain/balance/contractedTarget";

export const DMBC_ANCHOR = "2026-07-11";

export const DMBC_CONFIG = buildRotaPatternConfig(
  { cycle_length: 5, cycle_unit: "week", cycle_anchor_date: DMBC_ANCHOR },
  ["A", "B", "C", "D", "E"].map((g, position) => ({ position, group_id: g })),
  [
    { day_offset: 0, kind: "rota_saturday", fraction_of_standard: 0.5 },
    { day_offset: 1, kind: "rota_sunday", fraction_of_standard: 0.5 },
    { day_offset: 3, kind: "comp_tuesday", fraction_of_standard: 0 },
  ],
);

/** A RotaContext for an employee in `group` from `effectiveFrom` onward. */
export function rotaFor(group: string, effectiveFrom = "2020-01-01"): RotaContext {
  return { config: DMBC_CONFIG, memberships: [{ effective_from: effectiveFrom, group_id: group }] };
}

/** A RotaContext with multiple effective-dated group memberships. */
export function rotaMemberships(
  memberships: { effective_from: string; group_id: string }[],
): RotaContext {
  return { config: DMBC_CONFIG, memberships };
}
