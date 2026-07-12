# Security Review — 2026-07-11

**Scope:** Auth, multi-tenant isolation, input validation, server-action fuzzing, CSV import, dependencies.
**Reviewer:** Claude (Opus 4.8), structured audit against the supplied checklist.
**Target reviewed:** source at `C:\Users\marsh\dev\flexitime-app` @ migrations `0001`–`0008`.
**Method:** audit-only. **No application code was modified.**

---

## ⚠️ Read this first — method limitation

**I could not run the live dynamic tests.** This environment has **no Docker and no Supabase CLI**, so a local Supabase stack could not be started, and the ground rules (correctly) forbid touching the live/pilot project. Every finding below therefore comes from **source-level analysis** of the RLS policies, SQL triggers/constraints, and server actions — not from executing cross-tenant requests against a running database.

Consequence: the findings marked **`needs-live`** are logically derived and I'm confident in the reasoning, but they have **not been reproduced against Postgres with JWT-scoped roles**. Before acting, stand up a local stack (`supabase start`, apply `0001`–`0008`), seed the two orgs (Appendix A), and run the exact repro steps given per finding. Findings marked **`static-certain`** are structural facts about the SQL/code that don't require execution to confirm.

**No confirmed active cross-tenant *data-leak* (read path) was found** in the current code — migration `0005` closes the read-side leak it was written for, and it holds for every table I traced. So there is **no bold "dangerous to leave undocumented" emergency** in the read path. However, **two High-severity cross-tenant *write* gaps** exist (F1, F2) — please prioritise them before onboarding org #2.

---

## Summary

The multi-tenant read isolation added in `0005` is sound: `auth_same_org()` correctly re-gates every `employee`/`schedule`/`time_entry`/`holiday`/`booking`/`correction`/`balance`/`notification`/`audit` read and the admin write branches that route through those tables. Role-escalation by ordinary employees/managers is blocked in depth (RLS *and* the `enforce_role_admin_only` trigger). The service-role key is server-only and never imported into a client component. Password policy, the holiday 60-day cap, and the 28-day backdate window are all enforced server-side, not just in the form.

The gaps are concentrated in **three areas the `0005` sweep did not reach**: (1) the `rota_group_member` write policy still uses a bare `auth_is_admin()` with no org check — the exact case the prompt flagged; (2) the `enforce_role_admin_only` trigger lets an existing org admin mint a **platform superadmin**, crossing the tenant boundary entirely; and (3) several server actions trust client-supplied IDs (`manager_id`, correction `requested_change`) and rely on invariants that no constraint enforces. Plus the usual CSV formula-injection-on-export gap and a set of dev-only dependency CVEs.

---

## Fix log — F1–F4 closed (2026-07-11)

The two High findings and the two pay/access-impacting Mediums have been fixed. Remaining items (F5 onward) are deferred to a later pass.

| # | Status | Closed by |
|---|--------|-----------|
| F1 | **Fixed** | `0009_superadmin_escalation_guard.sql` — `enforce_role_admin_only()` now requires an existing superadmin (or the `auth.uid() is null` service-role/seed path) to grant *or* revoke `superadmin`; admin↔manager↔employee transitions unchanged. `createOrganization` confirmed still inserts the invited admin as `role='admin'`. |
| F2 | **Fixed** | `0009` — `rota_member_write` re-gated to `auth_is_admin() and auth_same_org(employee_id) and <group in auth_org_id()>`. Plus an app-level org check in `assignMember` (`src/app/admin/rota/actions.ts`). |
| F3 | **Fixed** | `pickAllowedChange()` (`src/domain/corrections/requestedChange.ts`, whitelist = `clock_in_at`/`clock_out_at`/`break_minutes`) applied in `approveCorrection`; injected keys (e.g. `employee_id`) are dropped. Covered by `tests/requestedChange.test.ts` (5 tests). |
| F4 | **Fixed** | `0009` — manager branch of `schedule_write` / `holiday_write` / `time_entry_delete` / `entitlement_write` wrapped in `auth_same_org(employee_id)`; new `employee_manager_same_org` trigger rejects a cross-org `manager_id`; app-level org checks in `reassignManager` and `addEmployeeAdmin`. |

`npm run typecheck` clean; `npm test` 100/100 green. **Live two-org RLS/trigger QA was NOT run in the fix environment (no Docker/Supabase CLI available)** — the exact repro steps are embedded in `0009`'s MANUAL QA block and must be executed against a local/staging stack (seeded per Appendix A) before these fixes are considered verified in production.

---

## Fix log — F3 live-verified + F5–F13 closed (2026-07-11, second pass)

A dedicated **staging** project (`ruecjojhfkiwmhqxcyaf`, separate from the pilot/prod `lhobixfeleisbniruyts`) is now available, seeded with the Appendix A two-org fixture. The remaining findings are closed:

| # | Status | Closed by |
|---|--------|-----------|
| F3 | **Fixed + live-verified** | Whitelist reproduced against real RLS on staging: as Org A employee, inserted a `correction_request` with an injected `employee_id` (→ A_manager); as A_manager, ran the approval. **Fixed path (`pickAllowedChange`): the entry's `employee_id` was unchanged** while the whitelisted `clock_in_at` applied. A side-by-side raw-spread simulation of the pre-fix code **did re-attribute** the entry — proving RLS alone does not stop it and the whitelist is load-bearing. |
| F5 | **Fixed** | `0010_privacy_notice_org_scope.sql` — added `org_id` (FK, NOT NULL after backfill to the oldest org), `version_number` now unique **per org**, `privacy_write` requires `org_id = auth_org_id()`, `privacy_select` scopes authenticated users to their org (anon still reads the public page). `publishPrivacyNotice` stamps `org_id` and computes `nextVersion` per-org; `seed.sql` updated. |
| F6 | **Fixed** | `escapeCell` (`src/lib/csv.ts`) now prefixes any cell starting with `= + - @` / tab / CR with a leading `'` and quotes it (covers the timesheet export via `toCsv`). CSV import **flags** (does not strip) such names/emails via a non-blocking `warnings[]` on each parsed row, surfaced in the import preview. Tests: `tests/csv.test.ts` (5), `tests/csvEmployeeImport.test.ts` F6 block (3). |
| F7 | **Fixed** | `vitest` bumped to `^4` (4.1.10 — full suite re-run green, no setup changes needed), dev `postcss` to `^8.5.10` (8.5.17). `next` kept on `^15` (the `npm audit fix --force` next→9.3.3 downgrade is spurious and was **not** taken). Remaining 2 moderate audit items are `next`'s bundled build-time postcss — accepted. |
| F8 | **Fixed** | `requireUser({ allowPasswordChange })` now redirects to `/change-password` whenever `must_change_password` is set — a shared server-side backstop hit by every action/role gate, closing the "POST an action to the allowed path" gap. `changePassword` opts out so it can clear the flag. |
| F9 | **Fixed** | `bookFlexi` (`src/app/flexi/actions.ts`) routes the "new booking pending" notification through the service-role `notify()` helper instead of the anon/RLS insert that had been silently denied since `0003`. |
| F10 | **Confirmed (no code)** | Prod Auth config verified via the Management API: `jwt_exp = 3600` (1h, default — not raised), refresh-token rotation on. Documented as an accepted tradeoff in `docs/COMPLIANCE.md`. |
| F11 | **Confirmed (no code)** | Prod Auth config verified: platform `rate_limit_*` controls all set and non-zero (token 150/5min, verify/OTP/anon 30, email 2). Platform limiting is enabled, so no app-level limiter added. Documented in `docs/COMPLIANCE.md`. **Deliberate decision, not an oversight:** platform rate limiting was confirmed enabled via the Auth config, so an app-level limiter was *intentionally* not added — it would be redundant with the platform limiter already in force. Revisit only if a future deployment disables the platform controls. |
| F12 | **Fixed** | `publishPrivacyNotice` validates `effective_from` is a parseable date (`Number.isNaN(parsed.getTime())`) and returns a friendly validation error instead of a raw 500. |
| F13 | **Confirmed accurate (no code)** | The `audit_log` no-`org_id` visibility limitation remains correctly documented in `0005` (lines 146–153) — scopes by actor's org, notes the nulled-actor edge case, fails closed. Left as an accepted limitation. |

`npm run typecheck` clean; `npm test` **108/108 green** (under vitest 4). Migration `0010` is written but **not yet applied to staging/prod** — that happens in the later production-migration phase, where `0009`'s and `0010`'s MANUAL QA blocks are run against staging before prod.

---

## Findings

| # | Sev | Area | Finding | Verified |
|---|-----|------|---------|----------|
| F1 | **High** | Auth / cross-tenant | Org admin can self-escalate to platform **superadmin** via a direct DB update; the role-guard trigger doesn't protect the `superadmin` role | needs-live |
| F2 | **High** | Multi-tenant isolation | `rota_group_member` write RLS (`rota_member_write`) uses bare `auth_is_admin()` — **cross-tenant write** of rota membership (pay-adjacent once the engine is wired in) | static-certain |
| F3 | **Medium** | Server actions / integrity | `approveCorrection` mass-assigns client-controlled `requested_change` JSONB into `time_entry` — a crafted correction row (direct API insert) can set unintended columns (`employee_id`, `is_backdated`, …) on approval | static-certain |
| F4 | **Medium** | Multi-tenant isolation | Cross-org `manager_id` is not prevented; the manager branch of `schedule_write` / `holiday_write` / `time_entry_delete` / `entitlement_write` is **not** org-guarded, so a cross-org manager link yields cross-tenant writes. The `0005` "manager ⇒ same org" invariant is unenforced | needs-live |
| F5 | **Medium** | Multi-tenant isolation | Privacy notice is **global, not org-scoped** (`privacy_notice_version` has no `org_id`; `privacy_write` = bare `auth_is_admin()`). Any tenant's admin publishes the notice every tenant sees | static-certain |
| F6 | **Medium** | CSV import/export | **CSV formula injection**: `toCsv()` does not neutralise leading `= + - @` (tab/CR); timesheet export emits employee name/email verbatim → Excel/Sheets formula execution in the admin's context. Import doesn't sanitise either | static-certain |
| F7 | **Medium** | Dependencies | `npm audit`: vitest (critical), vite (high), esbuild/postcss/next (moderate). **All dev/build-time — not reachable in the deployed runtime**, but should be patched | static-certain |
| F8 | **Low** | Auth / session | Forced-password-change is enforced **only** in middleware; server actions don't re-check `must_change_password` and may be driven by POSTing an action to the allowed `/change-password` path | needs-live |
| F9 | **Low** | Reliability / hardening | `bookFlexi` inserts the manager notification via the **anon/RLS client**, but `0003` removed the `notification` insert policy → the insert is silently denied (broken since `0003`; other paths use the service-role `notify()`) | static-certain |
| F10 | **Low** | Auth / session | Logout revokes the refresh token but the stateless access JWT stays valid until expiry (~1h); a captured access token replays until `exp`. Standard Supabase behaviour — mitigate with a short JWT TTL | needs-live |
| F11 | **Low** | Auth / rate-limit | No app-level rate limiting on `signIn`, nor on the `signInWithPassword` "same password" probe in `changePassword`; relies entirely on Supabase Auth platform limits (confirm they're enabled for this project) | needs-live |
| F12 | **Low** | Input validation | `publishPrivacyNotice` calls `new Date(effectiveFromRaw).toISOString()` on unvalidated input → `RangeError`/500 on a malformed date | static-certain |
| F13 | **Info** | Audit visibility | `audit_log` has no `org_id`; `0005` scopes admin visibility by the *actor's* org, so rows whose `actor_id` was later nulled become admin-invisible (already documented in `0005`) | static-certain |

---

### F1 — Org admin can self-escalate to platform superadmin — **High** *(needs-live)*

**Where:** `0003_hardening.sql` `enforce_role_admin_only()`; `0008_superadmin.sql`; `src/lib/auth/session.ts` `requireRole`.

**What happens:** The role-guard trigger only distinguishes *admin* from *non-admin*:
```sql
if new.role is distinct from old.role and auth.uid() is not null and not auth_is_admin() then raise ...
```
For an admin actor `not auth_is_admin()` is false, so **any** target role is allowed — including `superadmin`. The check constraint `employee_org_required_unless_superadmin` permits `role='superadmin'` with a non-null `org_id`, and `employee_update` RLS lets a same-org admin update their own row. So an org admin, using **their own JWT via a direct Supabase call (bypassing the UI)**, can run:
```sql
update employee set role = 'superadmin' where id = auth.uid();
```
This succeeds. `/superadmin` and its `createOrganization` action gate on `requireRole("superadmin")` (`employee.role === 'superadmin'`), which the escalated user now satisfies — giving them the cross-org, service-role-backed platform surface (list every org, create orgs, invite admins).

**Why the app UI doesn't expose it:** `changeRole` (`src/app/admin/actions.ts`) whitelists `ROLES = ['employee','manager','admin']` and rejects `superadmin`. The escalation is only reachable by calling the DB directly — which is exactly the threat model in scope ("direct Supabase client call using the session JWT").

**Repro (run on staging):** sign in as Org A admin (anon key, real JWT); `update employee set role='superadmin' where id=auth.uid();` → expect it to be **rejected**, currently expected to **succeed**. Then confirm `/superadmin` becomes reachable for that user.

**Should happen:** only a superadmin (or the service role / `auth.uid() IS NULL` seed path) may grant or assume `superadmin`.

**Suggested fix (do not implement in this pass):** extend `enforce_role_admin_only` so that setting `new.role='superadmin'` (or changing *away* from it) requires the actor to already be a superadmin or the service role; keep admin↔manager↔employee transitions as-is.

---

### F2 — `rota_group_member` write is not org-scoped — **High** *(static-certain)*

**Where:** `0004_rota_engine.sql` `rota_member_write`; `src/app/admin/rota/actions.ts` `assignMember`.

**What happens:** This is the case the prompt asked to re-verify. The `0005` sweep fixed every policy that gated on a bare `auth_is_admin()` **except** this one:
```sql
create policy rota_member_write on rota_group_member
  for all using (auth_is_admin()) with check (auth_is_admin());
```
No `auth_same_org` / `auth_org_id` predicate. The `select` policy (`auth_can_access_employee`) *was* fixed transitively by `0005`, but **write was not** — the helper change was **not** enough for the write path. `assignMember` uses the RLS client and validates nothing about org membership in app code, so it relies entirely on this policy. Any org admin can `insert/update/delete` a `rota_group_member` row referencing **any org's** `employee_id` and **any org's** `group_id` (cross-org in either direction).

**Impact:** cross-tenant integrity/availability now (an Org A admin can add/remove Org B employees from Org B groups, disrupting their rota); **pay-adjacent** once the config-driven engine is wired into `contractedTarget.ts` (per project notes it currently is not — that's why this is High, not Critical).

**Repro (staging):** as Org A admin, direct call:
```sql
insert into rota_group_member (group_id, employee_id, effective_from)
values ('<OrgB group id>', '<OrgB employee id>', current_date);
```
Expect **denied**; currently expected to **succeed**.

**Suggested fix:** re-gate to mirror the other `0005` fixes, e.g. require `auth_is_admin() and auth_same_org(employee_id)` **and** that the target `group_id`'s `org_id = auth_org_id()`. Also add an app-level org check in `assignMember` for defence in depth.

---

### F3 — `approveCorrection` mass-assigns client-controlled JSONB — **Medium** *(static-certain)*

**Where:** `src/app/approvals/actions.ts` `approveCorrection`; `correction_request.requested_change` (`0001`).

**What happens:**
```js
.update({ ...(req.requested_change as object), entry_type: "manual_correction" })
.eq("id", req.time_entry_id)
```
`requested_change` is a free-form `jsonb`. The submit action (`submitCorrection`) only ever writes `clock_in_at`/`clock_out_at`/`break_minutes`, but **RLS does not constrain the JSONB's keys**. An employee can insert a correction request **directly via their own JWT** with a crafted payload — `correction_insert` only checks `auth_can_access_employee(employee_id)`, not the contents:
```sql
insert into correction_request (employee_id, time_entry_id, requested_change, reason, status)
values (auth.uid(), '<own entry>', '{"employee_id":"<colleague id>","break_minutes":0}', 'x', 'pending');
```
On approval the manager unknowingly executes an arbitrary column update on the time entry. Setting `employee_id` **re-attributes worked time to another person** (pay impact); `is_backdated`, `entry_type`, `created_at`, even `id` are equally settable. The blast radius is bounded by the `time_entry_update` `with check` (the resulting row must still be in the approver's access scope) and by DB constraints (`clock_out_after_in`), but reassigning within the approver's own team is well within that bound.

**Repro:** as employee, direct-insert the crafted `requested_change` above; as their manager, approve via the UI; observe the target entry's `employee_id` changed.

**Should happen:** only the intended editable fields are applied.

**Suggested fix:** on approval, whitelist keys — pick `clock_in_at`, `clock_out_at`, `break_minutes` explicitly from `requested_change` rather than spreading it. (Optionally also validate the shape at insert time.)

---

### F4 — Cross-org `manager_id` is not prevented; manager write branches aren't org-guarded — **Medium** *(needs-live)*

**Where:** `0005` `schedule_write` / `holiday_write` / `time_entry_delete`; `0007` `entitlement_write`; `src/app/admin/actions.ts` `reassignManager` / `addEmployeeAdmin`.

**What happens:** `0005` asserts *"manager branches already imply same-org (a manager and their report share an org by construction)"* — but **no constraint enforces it.** `reassignManager` and `addEmployeeAdmin` set `manager_id` from a client-supplied value and never check it belongs to the acting admin's org (the `employee_update` `with check` validates only the *edited* row's org, not the new `manager_id`'s org). The write policies' manager branch is:
```sql
or exists (select 1 from employee e where e.id = employee_id and e.manager_id = auth.uid())
```
— **not** wrapped in `auth_same_org`. So if an Org A admin sets an Org A employee's `manager_id` to an Org B user, that Org B user can then write the Org A employee's schedule / holiday / delete their time entries / edit leave entitlement. (Note: `auth_can_access_employee` in `0005` *does* wrap its manager branch in `auth_same_org`, so cross-org *reads* are still blocked — this gap is write-only and specific to these four policies.)

**Repro:** as Org A admin, `update employee set manager_id='<OrgB user>' where id='<OrgA employee>';` then as that Org B user, `insert into holiday_entry(...)` / `update employee_schedule ...` for the Org A employee → currently expected to succeed.

**Suggested fix:** either (a) wrap each manager branch in `auth_same_org(employee_id)`, and/or (b) add a DB constraint/trigger that `manager_id`'s org must equal the employee's org, and validate org in `reassignManager`/`addEmployeeAdmin`.

---

### F5 — Privacy notice is global, not per-tenant — **Medium** *(static-certain)*

**Where:** `0001` `privacy_notice_version` (no `org_id`); `0002` `privacy_write` (`auth_is_admin()` only, not org-scoped); `src/app/admin/privacy/actions.ts`; public `/privacy-notice`.

**What happens:** There is a single global privacy-notice table with globally-unique `version_number`, public read, and write open to **any** org's admin. In the single-tenant pilot this is fine, but under the `0008` multi-tenant model one tenant's admin controls the privacy notice shown to **every** tenant's staff, and `publishPrivacyNotice` computes `nextVersion` as a global `max+1` (concurrent publishes across orgs can also collide on the unique constraint).

**Suggested fix:** add `organization.id` to `privacy_notice_version`, scope `privacy_write` to `org_id = auth_org_id()`, scope the public notice lookup to the viewer's org, and make `version_number` unique per org.

---

### F6 — CSV formula injection on export — **Medium** *(static-certain)*

**Where:** `src/lib/csv.ts` `escapeCell`; `src/app/admin/export/timesheet/route.ts` (emits `Employee` name + `Email`); `src/domain/import/csvEmployeeImport.ts` (no sanitisation on ingest).

**What happens:** `escapeCell` only quotes for delimiter safety (`/[",\r\n]/`). A field like `=HYPERLINK("http://evil","click")` or `+cmd|'/C calc'!A1` is written **verbatim** (it contains no comma/quote, so it isn't even quoted). The timesheet CSV is "the official record", opened in Excel/Sheets by admin/HR — the formula executes in their context. Employee names/emails enter the system via CSV import or the add-employee forms (manager/admin-gated, but often sourced from an upstream HR export that the reviewer doesn't control). The import parser validates email *format* but does not reject or neutralise leading formula characters in `name`.

**Suggested fix:** on CSV *output*, prefix any cell beginning with `= + - @` (and tab / CR) with a `'` or a leading space (and still quote it). Optionally also flag such values on import.

---

### F7 — Dependency vulnerabilities (dev/build-time only) — **Medium** *(static-certain)*

`npm audit` (7 total: 1 critical, 1 high, 5 moderate). **Every one is a `devDependency` or build-time transitive** — none are in the deployed runtime bundle (runtime deps are only `next`, `react`, `react-dom`, `@supabase/*`):

| Pkg | Sev | Advisory | Reachable in prod? |
|-----|-----|----------|--------------------|
| vitest ≤3.2.5 | critical | Vitest UI server can read/execute arbitrary files | No — dev test runner, only with `--ui` |
| vite ≤6.4.2 | high | `server.fs.deny` bypass on Windows alt paths | No — dev server (via vitest) |
| esbuild ≤0.24.2 | moderate | Dev server accepts cross-origin requests | No — dev only |
| postcss <8.5.10 | moderate | XSS via unescaped `</style>` in stringify | Build-time only |
| next (bundled postcss) | moderate | inherits postcss | Build-time only |
| @vitest/mocker, vite-node | moderate | inherit vite | No — dev only |

**Note:** `npm audit fix --force` suggests downgrading `next` to `9.3.3` — that's spurious; do **not** take it. Correct remediation: bump `vitest` to 4.x (breaking — re-run the 64 tests), bump the dev `postcss` to ≥8.5.10, keep `next` on ^15. Practical production risk today is low; treat as hygiene.

---

### F8 — Forced-password-change enforced only at the middleware layer — **Low** *(needs-live)*

**Where:** `src/lib/supabase/middleware.ts`; all `src/app/**/actions.ts`.

**What happens:** GET navigation is correctly hard-blocked to `/change-password` while `must_change_password` is true. But server actions are dispatched by action-ID and can be POSTed to **any** route path; the middleware explicitly lets `pathname === '/change-password'` through, and no server action independently re-checks `must_change_password`. A user in the forced-change state may therefore be able to invoke other self-scoped actions (`clockIn`, `bookFlexi`, `submitCorrection`, …) by POSTing them against `/change-password`. **Impact is modest** — every such action is RLS-scoped to the user's own data, which they'll be able to touch anyway once they change the password — so this is a defence-in-depth/policy-integrity gap, not a data-exposure hole. Confirm against Next's action routing on staging.

**Suggested fix:** add a shared guard (e.g. in `requireUser`) that rejects mutating actions when `must_change_password` is true.

---

### F9 — `bookFlexi` notification silently denied since `0003` — **Low** *(static-certain)*

**Where:** `src/app/flexi/actions.ts`.

`bookFlexi` inserts the "new booking pending" notification via the **anon/RLS** server client:
```js
await supabase.from("notification").insert({ ... });   // no error captured
```
Migration `0003` **dropped** the `notification` insert policy (to stop spoofing), so RLS now denies this insert; the error is discarded and the manager is never notified of a pending booking. Every other notification path was migrated to the service-role `notify()` helper — this one was missed. Not exploitable, but it's a broken control path introduced by a security migration, so worth tracking here.

**Suggested fix:** route this through `notify()` like `submitCorrection` does.

---

### F10 — Access JWT survives logout until expiry — **Low** *(needs-live)*

`signOut()` calls `supabase.auth.signOut()` (global scope), which revokes refresh tokens server-side — but Supabase access tokens are **stateless JWTs**, valid until `exp` regardless of logout. A token captured before logout will pass `getUser()` until it expires. This is standard Supabase behaviour, not a code defect; mitigate by keeping the JWT TTL short (default 1h — confirm it hasn't been raised) and note it in the threat model. Verify by replaying a captured `Authorization: Bearer` after logout on staging.

---

### F11 — No app-level rate limiting — **Low** *(needs-live)*

`signIn` and the `signInWithPassword` "is this the same password?" probe in `changePassword` have no app-level throttle; brute-force resistance depends entirely on Supabase Auth's platform limits, which are **not always enabled by default** depending on plan/config. The change-password probe is a second login-rate consumer that could also trip legitimate users into a lockout. Confirm Auth rate-limiting is enabled for project `lhobixfeleisbniruyts`'s environment, and consider an app-level limiter if not.

---

### F12 — Unvalidated date in `publishPrivacyNotice` — **Low** *(static-certain)*

`new Date(effectiveFromRaw).toISOString()` throws `RangeError` on a malformed `effective_from`, surfacing as an unhandled 500 rather than a friendly validation error. Admin-only and non-destructive; validate the date first.

---

### F13 — `audit_log` has no `org_id` (visibility limitation) — **Info** *(static-certain)*

Already documented in `0005`: admin audit visibility is scoped by the *actor's* org, so rows whose `actor_id` is later nulled become admin-invisible. Not a leak (fails closed). A denormalised `audit_log.org_id` is the clean long-term fix if orphaned-actor visibility is ever needed.

---

## Confirmed safe (tested by source analysis, no issue found)

These are as valuable as the findings — they're the parts that held up.

- **`0005` read isolation holds for every enumerated table.** `auth_same_org()` correctly re-gates the admin branches of `employee_update`, `schedule_write`, `time_entry_delete`, `holiday_write`, `balance_write`, `notification_select`, `audit_select`, and `auth_can_access_employee` wraps its **admin *and* manager** branches in `auth_same_org`, so cross-org reads via `select`/`insert`/`update` on `employee`, `employee_schedule`, `time_entry`, `holiday_entry`, `flexi_booking`, `correction_request`, `notification`, `flexi_balance` are denied. (Re-confirm live with Appendix A.)
- **Employee/manager role escalation is blocked in depth.** An employee cannot update their own `employee` row at all (RLS: not admin, `manager_id ≠ self`). A manager editing a report's role is caught by the `enforce_role_admin_only` trigger. `changeRole` also whitelists roles. (The *admin→superadmin* case is the exception — F1.)
- **Audit / notification forgery blocked.** `0003` removed the client-insert policies; `writeAudit()`/`notify()` run service-role with a server-set `actor_id`/`recipient_id`.
- **Service-role key is server-only.** `SUPABASE_SERVICE_ROLE_KEY` (not `NEXT_PUBLIC_`) is read solely in `src/lib/supabase/admin.ts`; no `'use client'` file imports the admin client; `superadmin/page.tsx` is a server component.
- **SAR and timesheet exports are org-safe.** Both use the RLS-scoped server client (the admin's JWT), so a cross-org `employee_id` returns 404 / zero rows — no service-role bypass, no IDOR across tenants.
- **`addEmployee` / `addEmployeeAdmin` / CSV import derive org & role from the session,** not the client: `org_id = actor.org_id`, role forced to `employee` (parser + insert), CSV manager resolution uses the org-scoped RLS client so a `manager_email` can only resolve within the caller's org.
- **Superadmin routes are gated.** `/superadmin` page and `createOrganization` both `requireRole("superadmin")`; other roles are redirected to `/`. Service-role reads happen only *after* that gate.
- **Password policy is server-side** (`changePassword`: length ≥ 8, match, not-identical-to-current via a real auth probe) — not skippable by calling the action directly.
- **Double clock-in race** is closed by the `one_open_session_per_employee` partial unique index; `clockIn` treats `23505` as a no-op.
- **Holiday range** is capped at 60 days **server-side** (`MAX_HOLIDAY_RANGE_DAYS`, with a `span < 0` guard); **backdating** is capped at 28 days in the action **and** the `enforce_backdating_window` trigger.
- **CSV import validation** rejects bad emails, in-file and cross-org duplicate emails, non-`employee` roles, empty/invalid `working_days`, malformed `employment_start_date` / `leave_taken_dates`, and non-numeric hours; each import row is its own unit of work and rolls back (delete cascades child rows **and** deletes the auth user) on failure, so partial-batch state is clean.
- **No XSS sink.** Grep found **no** `dangerouslySetInnerHTML` / `innerHTML` / raw HTML interpolation anywhere; employee-supplied strings render through React's default escaping. (Formula injection in CSV export — F6 — is the separate, real issue.)
- **`correction`/`booking` approval ownership.** `approveCorrection` re-checks the target entry belongs to the requester (S4 guard); approval reads/writes go through the org-scoped RLS client. (The `requested_change` *contents* are the F3 issue — the ownership check itself is sound.)

---

## Items requiring a live environment to close out

The following checklist items could **not** be assessed from source and need the staging stack + Supabase dashboard:

1. **Invite-token reuse / expiry** (Supabase invite links after the password is set; expiry window) — platform behaviour, verify in Auth settings and by replay.
2. **Session/JWT invalidation after logout** (F10) — replay a captured access token.
3. **Auth rate-limiting** (F11) — confirm enabled for the project's plan/config.
4. **Every `needs-live` finding** (F1, F4, F8) — reproduce with the exact steps given.
5. **`0005`'s own manual-QA block** (lines 161–184) — the two-org read/write matrix.

I can generate a runnable seed + RLS-probe script (Node, `@supabase/supabase-js`, hard-guarded to refuse any non-localhost URL) once a local stack exists — say the word.

---

## Appendix A — Two-org seed (for the repeatable live pass)

Run against a **local/staging** DB only, after `0001`–`0008`. Create the six auth users in Studio (or via the Admin API) first, then:

```sql
-- 1. Orgs
insert into organization (name) values ('Org A — Test'), ('Org B — Test');

-- 2. One admin, one manager, one employee per org.
--    Replace <A_admin_uid> … with the auth.users ids you created.
--    (org ids: select id from organization where name like 'Org % — Test';)
insert into employee (id, name, email, role, org_id, employment_start_date, manager_id) values
  ('<A_admin_uid>',   'A Admin',   'a.admin@test.local',   'admin',   '<orgA>', '2026-01-01', null),
  ('<A_manager_uid>', 'A Manager', 'a.manager@test.local', 'manager', '<orgA>', '2026-01-01', null),
  ('<A_emp_uid>',     'A Emp',     'a.emp@test.local',     'employee','<orgA>', '2026-01-01', '<A_manager_uid>'),
  ('<B_admin_uid>',   'B Admin',   'b.admin@test.local',   'admin',   '<orgB>', '2026-01-01', null),
  ('<B_manager_uid>', 'B Manager', 'b.manager@test.local', 'manager', '<orgB>', '2026-01-01', null),
  ('<B_emp_uid>',     'B Emp',     'b.emp@test.local',     'employee','<orgB>', '2026-01-01', '<B_manager_uid>');

-- 3. A schedule + one time entry each so cross-org read/write tests have targets.
insert into employee_schedule (employee_id, effective_from, contracted_hours_per_week)
  select id, '2026-01-01', 37 from employee where email like '%@test.local';
```

Then, **signed in as each Org A role with a real JWT (anon key, never the service role)**, run the cross-tenant matrix from `0005` lines 161–184 plus the per-finding repro steps above. Every Org-B-targeted read should return 0 rows and every write should be denied — *except* confirm F2 (`rota_group_member`) and F1 (`superadmin` self-update), which are expected to currently **succeed** and must be fixed.

---

*End of report. No application code was modified during this review.*
