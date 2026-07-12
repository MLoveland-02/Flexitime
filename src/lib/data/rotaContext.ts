// Loads an org's active rota pattern + the employee's effective-dated group
// membership and assembles a RotaContext (Supabase rows → plain domain object,
// no Supabase types leaking into the domain layer — same style as
// employeeContext.ts). This is the live rota path (spec §7): the balance
// engine, flags and calendar consume the config-driven engine through this. It
// replaced the legacy per-employee rota-anchor path (see docs/ROTA-CUTOVER.md).
//
// Returns null when the org has no active pattern (a new org — Section 5 — has
// none, so everyone is "standard, no rota", which resolveRota handles).

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildRotaPatternConfig } from "@/domain/rota/rotaEngine";
import type { RotaContext } from "@/domain/balance/contractedTarget";

export async function loadRotaContext(
  supabase: SupabaseClient,
  employeeId: string,
): Promise<RotaContext | null> {
  const { data: employee } = await supabase
    .from("employee")
    .select("org_id")
    .eq("id", employeeId)
    .single();
  if (!employee) return null;

  // The org's active pattern (a well-formed org has at most one active pattern;
  // if several exist we take the earliest-created, deterministically).
  const { data: pattern } = await supabase
    .from("rota_pattern")
    .select("id, cycle_length, cycle_unit, cycle_anchor_date")
    .eq("org_id", employee.org_id)
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!pattern) return null;

  const [{ data: slotRows }, { data: effectRows }, { data: memberRows }] = await Promise.all([
    supabase.from("rota_pattern_slot").select("position, group_id").eq("pattern_id", pattern.id),
    supabase
      .from("rota_slot_effect")
      .select("day_offset, kind, fraction_of_standard")
      .eq("pattern_id", pattern.id),
    supabase
      .from("rota_group_member")
      .select("effective_from, group_id")
      .eq("employee_id", employeeId)
      .order("effective_from", { ascending: true }),
  ]);

  const config = buildRotaPatternConfig(
    {
      cycle_length: pattern.cycle_length,
      cycle_unit: pattern.cycle_unit,
      cycle_anchor_date: pattern.cycle_anchor_date,
    },
    slotRows ?? [],
    effectRows ?? [],
  );

  return {
    config,
    memberships: (memberRows ?? []).map((m) => ({
      effective_from: m.effective_from,
      group_id: m.group_id,
    })),
  };
}
