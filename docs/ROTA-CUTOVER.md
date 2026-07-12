# Rota cutover — legacy anchor path → config-driven engine

**Status: complete.** The config-driven rota engine (`src/domain/rota/rotaEngine.ts`,
fed live by `src/lib/data/rotaContext.ts`) is the sole rota path in production. The
legacy hardcoded path (`src/domain/rota/rotaPattern.ts` / `getRotaAdjustment`) and the
`employee_schedule.rota_anchor_saturday` domain field it read have been **removed**
(2026-07-12). This doc preserves the equivalence proof that justified the removal, so it
survives the deletion of the comparison code.

## What was retired

| Retired | Replaced by |
|---|---|
| `getRotaAdjustment(anchor, dateKey, dailyMin)` — DMBC-specific 5-week weekend rota hardcoded from a per-employee `rota_anchor_saturday` | `resolveRota(config, groupId, dateKey, dailyMin)` — pattern-agnostic engine driven by `rota_pattern` / `rota_group_member` rows (migration `0004_rota_engine.sql`) |
| `DomainSchedule.rota_anchor_saturday` (carried into the domain layer, read only by the legacy path) | group membership loaded via `loadRotaContext()` into a `RotaContext` |

The DB column `employee_schedule.rota_anchor_saturday` is left in place but **vestigial**
— nothing reads or writes it anymore (migration `0004`'s backfill already used it to seed
group membership). It can be dropped in a future migration if desired.

## The equivalence proof (recorded before the oracle was deleted)

Before removal, the config engine was proven **byte-for-byte behaviour-preserving** against
the legacy path for the pilot org's real rota. These tests all passed
(`npm test`, 108/108 green, 2026-07-11 → 2026-07-12) and were the reason the legacy code
was safe to delete:

- **`tests/rotaEngine.test.ts` — "matches `getRotaAdjustment` for every day of a ±2-cycle
  window":** for group A (≡ an employee anchored on the known rota Saturday `2026-07-11`),
  `resolveRota(CONFIG, "A", d, 444)` returned the same `{ kind, contractedMinutes }` as
  `getRotaAdjustment("2026-07-11", d, 444)` for **every** day `d` in
  `2026-05-01 … 2026-09-30` (a full ±2-cycle window, weekdays included).

- **`tests/rotaCutover.test.ts` — "config path ≡ legacy anchor path":** the *live*
  consumer `contractedMinutesForDay(...)` (schedule + rota + holiday composition) produced
  the identical daily contracted target as the reconstructed pre-cutover computation, for
  both a rota-enrolled employee (group A) and an unenrolled employee, across the same
  ±2-cycle window.

- **Neutral-cycle invariant:** over one full 35-day cycle from the anchor, the rota nets to
  zero — 25 weekday targets of 444 min, minus one comp Tuesday (−444), plus one worked
  weekend (Sat + Sun at 222 each = +444) → exactly `25 × 444`. Preserved by both paths.

## Equivalence facts encoded in the config (DMBC 5-week weekend rota)

The engine reproduces the legacy rota when configured as migration `0004` seeds it:

- cycle: 5 × `week`, anchor `2026-07-11`, slots position 0..4 → groups A..E;
- effects: `day_offset 0 → rota_saturday (0.5)`, `1 → rota_sunday (0.5)`,
  `3 → comp_tuesday (0.0)` — fractions of the employee's standard daily target, so
  part-timers scale (e.g. a 360-min day → 180-min half-day, 0 comp Tuesday).

Standalone unit tests for the engine now live in `tests/rotaEngine.test.ts` (they assert
these expected values directly, with no legacy oracle to compare against).
