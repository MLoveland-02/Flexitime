# Compliance pass — spec Section 2 (UK legal & regulatory)

Status of every Section 2 requirement. **Implemented** = enforced in code/DB in
this repo. **Config** = correct but depends on a deployment/hosting setting to
verify. **Commercial** = a contract/document the employer + supplier must sign
off outside the software.

| # | Requirement | Status | Where / note |
|---|---|---|---|
| 2.1 | Lawful basis (Art. 6(1)(b) contract + 6(1)(c) WTR) | Commercial | Employer documents this; referenced in the privacy-notice placeholder |
| 2.1 | Staff privacy notice, specific & easy to find | Implemented (text pending) | Versioned `privacy_notice_version`; public `/privacy-notice` linked from login; admin publishes at `/admin/privacy`. **Employer must replace placeholder text before go-live.** |
| 2.2 | WTR 48h — records + flaggable | Implemented | 17-week rolling average (`domain/wtr/wtrAverage.ts`), flagged on `/team`; opt-out per employee excludes them |
| 2.3 | 6-year retention of leave/holiday/pay-adjacent records | Implemented | No auto-purge anywhere; offboarding **freezes** (sets `employment_end_date`), never deletes. See "Retention" below |
| 2.4 | SAR — one-action full export | Implemented | `/admin/export/sar?employee_id=` → entries + corrections + audit + holidays + bookings + schedules + balances |
| 2.5 | No biometric data | Implemented | Auth is email/password (Supabase Auth) + web button; no fingerprint/face/iris anywhere |
| 2.6 | Audit trail (who/when/old→new/why) | Implemented | `audit_log`; `writeAudit` on every correction/booking/admin change; required `reason` on corrections; viewer at `/admin/audit` |
| 2.7 | EU/UK data region | Config ✅ | Supabase project pinned to London/EU (`lhobixfeleisbniruyts`) — confirmed at creation, cannot migrate later |
| 2.7 | HTTPS in transit (enforced) | Config | Vercel serves HTTPS and redirects HTTP by default — verify on the production domain |
| 2.7 | Encryption at rest | Config | Supabase encrypts at rest by default — verify in project settings |
| 2.7 | RBAC (managers can't see other teams) | Implemented | Row-Level Security (`0002_rls.sql`) via `SECURITY DEFINER` helpers: employee→own, manager→team, admin→company |
| 2.8 | Data Processing Agreement (DPA) | Commercial | Supplier ↔ employer, before go-live |
| 2.8 | Employer can export everything if relationship ends | Implemented | Company-wide CSV export + per-employee SAR export; employer owns the Supabase project |

## Retention (2.3)

- **No code path deletes pay-adjacent data.** Offboarding a leaver sets
  `employment_end_date` (which *freezes* the flexi balance) and `active = false`;
  the historical record stays fully intact and readable.
- There is **no scheduled purge / cron delete** in this codebase. Do not add one
  that removes records younger than 6 years.
- **Backups:** enable Supabase daily automated backups and retain them per the
  6-year policy (project setting — not code). PITR/backup retention on the paid
  tier should be reviewed against this.
- The only destructive operation in the code is rolling back an **orphaned auth
  user** when employee creation fails mid-way (`addEmployee*`) — that removes a
  just-created login with no associated records, not historical data.

## Session, tokens & rate limiting (security review F10 / F11)

Verified against the production project (`lhobixfeleisbniruyts`) Auth config via
the Supabase Management API on 2026-07-11.

- **Access-token lifetime (F10) — accepted tradeoff, not a defect.** Supabase
  access tokens are stateless JWTs, valid until `exp` regardless of logout;
  `signOut()` revokes the *refresh* token server-side but a captured access token
  replays until it expires. This is standard Supabase behaviour. The mitigation is
  a short TTL: **`jwt_exp` is 3600s (1 hour)** — the default, not raised — and
  **refresh-token rotation is enabled** (reuse-interval 10s). A stolen access
  token is therefore usable for at most ~1h post-logout, and the refresh chain is
  cut immediately. This is an understood, documented tradeoff — no code change.
- **Platform rate limiting (F11) — enabled, confirmed.** Brute-force resistance on
  `signIn` and on the "is this my current password?" probe in `changePassword`
  relies on Supabase Auth's platform limiter. Confirmed active for this project:
  the Auth `rate_limit_*` controls are all set and non-zero (e.g. token endpoint
  150/5min, verify/OTP 30, anonymous 30, email 2). Because the platform limiter is
  on, **no app-level limiter was added** (per the review's guidance). If a future
  deployment disables these, add an attempt-count-per-IP/email cooldown on `signIn`
  and the `changePassword` same-password probe.

## Outstanding before go-live (not code)

1. Employer supplies the **legally-reviewed privacy-notice text**; publish it via
   `/admin/privacy` (replaces the placeholder v1).
2. Sign the **DPA** (supplier ↔ employer).
3. Confirm **Supabase backup retention** matches the 6-year policy.
4. Verify **HTTPS enforcement** + **encryption at rest** on the production
   Supabase/Vercel settings.
