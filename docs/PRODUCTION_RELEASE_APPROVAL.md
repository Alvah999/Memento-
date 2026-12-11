# Production release approval package — Phase 4

Status: **awaiting owner approval. Nothing in this document has been executed against
production.** `main` is unchanged, Singapore is unchanged and the official domains still serve
the pre-Phase-4 bundle.

Release branch: `integration/master-system`. Release candidate SHA is recorded in §6 after the
final verification commit. Authoritative migration/apply detail: `docs/PHASE4_RELEASE_CHECKLIST.md`.
Backup procedure: `docs/SINGAPORE_BACKUP_RUNBOOK.md`.

## 1. What the owner is approving

1. Applying the 21 pending migrations (listed in the checklist §1) to Singapore
   `rtlmuclxvwdmoziwnzri`, in filename order.
2. Merging `integration/master-system` into `main`.
3. Deploying the release build to the existing Vercel projects and the two official domains.

No data rewrite, no table drop, no domain change, no credential change and no Super Admin change
is part of this approval.

## 2. Mandatory gates

| # | Gate | State |
|---|------|-------|
| G1 | Explicit written approval: "APPROVE PRODUCTION RELEASE" naming the release SHA | ☐ pending |
| G2 | Verified Singapore backup + tested restore (`SINGAPORE_BACKUP_RUNBOOK.md` §5 complete) | ☐ owner |
| G3 | `pg_cron` enabled on Singapore, or no policy carries `retention_days` | ☐ owner |
| G4 | `finance-evidence` bucket absent before apply | ☐ owner |
| G5 | Staging rehearsal green on the release SHA (checklist §3) | local pass; see §5 |
| G6 | Browser walkthrough with an AAL2 Super Admin, Manager and Employee on the release build | local pass (five roles, 5/5, 46.9 s); production pending |
| G7 | Super Admin `aaminkhuslen@gmail.com` and all memberships unchanged | verified read-only |
| G8 | Rollback plan accepted (checklist §6) | documented |

## 3. Consolidated owner decisions

The owner approved the Batch 05 policy set on 2026-12-11. The full matrix, conflicts and open
edge cases are in `docs/BATCH05_POLICY_RECONCILIATION.md`; the decision register is
`docs/DECISIONS.md`.

| Policy | Approved decision | Implementation state at this SHA |
| --- | --- | --- |
| Attendance cohort | Employee, Manager, CEO | Implemented (Batch 06) — publish validation rejects other roles; policy unseeded per environment |
| Schedule | Mon–Fri 10:00–19:00, break 13:00–14:00, Asia/Ulaanbaatar | Implemented (Batch 06) — configurable; owner must publish the policy |
| Holidays | Mongolian public + company holidays | Implemented (Batch 06) — fixed statutory dates derive per year; company calendar from the policy or `public.holidays`; lunar dates owner-supplied |
| Overtime | Manager-approved | Implemented (Batch 06) — `overtime` request with Manager decision; KPI counts approved intervals only |
| Geolocation | Office check-in/out, Ventura geofence | Implemented (Batch 06) — numeric parameters still owner-supplied |
| Raw coordinates | Discard after verification | Implemented (Batch 06) — the clock RPC never persists coordinates |
| Location failure | Allow and flag for review | Implemented (Batch 06) — event recorded and queued for CEO-only review |
| Attendance corrections | CEO only | Implemented (Batch 06) — role-bound inbox and decision; self-decision refused |
| Leave/WFH/trips | Manager review, CEO final | Implemented (Batch 06) — two stages recorded; CEO cannot skip Manager review |
| KPI formulas | Verified Ventura formulas | Implemented; overtime now gated by approval |
| Team KPI | CEO and Super Admin only | **Conflict** — permission-shaped |
| Historical KPI | Frozen with audited corrections | Frozen; no audited correction path |
| Purchase approval | CEO directly; no Manager forwarding | **Conflict** — forward step required |
| Receipt verification | Managers may verify own uploads | Already permitted |
| External rentals | Disabled | Default false; RPC still present behind flag |
| Durable vs consumable | Durable → Equipment; consumable → expense | Configurable via classifications |
| Abandoned receipts | Seven-day retention | **Gap** — no cleanup job |
| Finance | General expenses inside Finance | **Conflict** — project-scoped only |
| Evidence archive | CEO/Super Admin read; narrow Manager upload/verify | **Conflict** — Manager read is broad |
| MFA | Signup enrollment, session reuse, protected-action assurance | Implemented |
| UI | Current MEMENTOS design authoritative | Implemented; visual signoff still open |

**Release implication.** Batch 06 implemented the approved attendance policies in migration
`20261211090000_batch6_attendance_policy.sql`. The attendance subset of the matrix is no longer a
conflict. The purchasing, finance, team-KPI and historical-KPI conflicts marked above remain, so
the release can be described as attendance-policy-complete only, never policy-complete.

**Still open before the remaining policies can activate:** numeric office geofence parameters and
the publisher of the attendance policy per environment, self-approval and Manager/CEO escalation
rules, the lunar holiday calendar source, historical-KPI correction authority, receipt-cleanup
start, general-expense scope, purchase ceiling handling, and visual signoff (D1). Until those are
answered, the unresolved operations stay pending and cannot be transitioned by an unauthorized
role.

## 4. Apply and deploy order (only after G1–G4)

1. Freeze SPA deploys; announce the window.
2. Take and verify the Singapore backup; record timestamp, ciphertext SHA-256 and TOC check.
3. Apply the 21 migrations one file at a time, recording each exit status; stop on first error.
4. Run the post-apply queries in checklist §4.3 (21 new rows for 106 total, new tables/columns, 11 permission
   keys, the three new keys `allowed = false`).
5. Confirm Super Admin sign-in and that `require_privileged_mfa()` rejects AAL1.
6. Merge the approved SHA into `main`; let CI and Vercel build it.
7. Verify both official domains serve the new bundle; run the non-destructive live smoke.

## 5. Verification evidence

Filled from the final release candidate run. Local evidence is recorded in
`docs/PHASE4_RELEASE_CHECKLIST.md` §7. Browser evidence is recorded in
`tests/e2e/README.md` and the final CI run links. Production evidence is added only after the
approved deploy.

Browser result on the release candidate: five Playwright specs (super_admin, ceo, manager,
employee, client) passed against the local Supabase stack — real login form, first-time TOTP
enrollment, all eleven staff routes, the seeded project/task/asset, the inactive attendance
policy, the manager's denied review inbox, and the client's exact rejection message. Two
consecutive runs were green (46.9 s, then 47.8 s) with no reseed in between and zero uncaught
page errors. The only HTTP failures were the expected local legacy-Django-bridge probes
(`csrf` 404, `logout` 501) and, in the client spec, the transient pre-rejection `projects` 401.

CI and preview verification for `dc6f519` is **not observable from the release device**: the
repository is private and there is no authenticated `gh` CLI or API token there. The owner must
confirm the `CI`, `Supabase CI` and Vercel preview results for `dc6f519` before issuing G1; the
local gates in this document are already green.

## 6. Release identity

| Item | Value |
|------|-------|
| Branch | `integration/master-system` |
| Release candidate SHA | `dc6f519` (documentation-only commits may follow) |
| Base `origin/main` | `e86f837` (Phase-4 base `680b412`; main since added only the Jekyll workflow). Merge check: clean, no conflicts. |
| Supabase project | Singapore `rtlmuclxvwdmoziwnzri` (unchanged) |
| Official domains | `https://mementos-app.vercel.app` / `https://mementosadmin.vercel.app` |

## 7. Sign-off

Owner: ____________________  Date: __________  Release SHA: ____________________

Statement: "APPROVE PRODUCTION RELEASE" issued only after G1–G8 are satisfied.
