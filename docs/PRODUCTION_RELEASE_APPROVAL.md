# Production release approval package — Phase 4

Status: **awaiting owner approval. Nothing in this document has been executed against
production.** `main` is unchanged, Singapore is unchanged and the official domains still serve
the pre-Phase-4 bundle.

Release branch: `integration/master-system`. Release candidate SHA is recorded in §6 after the
final verification commit. Authoritative migration/apply detail: `docs/PHASE4_RELEASE_CHECKLIST.md`.
Backup procedure: `docs/SINGAPORE_BACKUP_RUNBOOK.md`.

## 1. What the owner is approving

1. Applying the 23 pending migrations (listed in the checklist §1) to Singapore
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
| G5 | Staging rehearsal green on the release SHA (checklist §3) | local pass on 2026-12-11: 9/9 SQL smokes, 17/17 Playwright, build, 63 Django; production pending |
| G6 | Browser walkthrough with an AAL2 Super Admin, Manager and Employee on the release build | local pass (five role specs plus business-ops, 17/17 in 3.4 min); production pending |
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
| Team KPI | CEO and Super Admin only | Implemented (Batch 07) — role-bound; Manager denied even with `kpi.team.read` |
| Historical KPI | Frozen with audited corrections | Implemented (Batch 07) — append-only `kpi_snapshot_corrections` with actor, reason and before/after |
| Purchase approval | CEO directly; no Manager forwarding | Implemented (Batch 07) — CEO decides `submitted`; forwarding refused |
| Receipt verification | Managers may verify own uploads | Implemented (Batch 07) — recording Manager uploads; CEO/SA read; paths withheld from others |
| External rentals | Disabled | Implemented (Batch 07) — RPC always refuses; configuration cannot re-enable |
| Durable vs consumable | Durable → Equipment; consumable → expense | Implemented — configurable classifications; duplicate serial/registration rejected |
| Abandoned receipts | Seven-day retention | Implemented (Batch 07) — seven days from recording; audited idempotent cleanup returns the request to `approved` |
| Finance | General expenses inside Finance | Implemented (Batch 07) — org-wide expenses in the Finance surface |
| Evidence archive | CEO/Super Admin read; narrow Manager upload/verify | Implemented (Batch 07) — CEO/SA at AAL2 plus the recording Manager's own receipt |
| MFA | Signup enrollment, session reuse, protected-action assurance | Implemented |
| UI | Current MEMENTOS design authoritative | Implemented; visual signoff still open |

**Release implication.** Batch 06 implemented the approved attendance policies in migration
`20261211090000_batch6_attendance_policy.sql` and Batch 07 implemented the remaining purchasing,
finance, equipment, KPI and receipt policies in
`20261211110000_batch7_remaining_business_policies.sql`. No row in the matrix above is still marked
as a conflict or gap. "Policy-complete" still requires the owner confirmations below and a clean
full regression on the target environment; it does not authorize production.

**Still open before production:** numeric office geofence parameters and the publisher of the
attendance policy per environment, self-approval and Manager/CEO escalation rules, the lunar
holiday calendar source, general-expense scope confirmation, purchase-ceiling handling, and visual
signoff (D1). Until those are answered, the unresolved operations stay pending and cannot be
transitioned by an unauthorized role.

## 4. Apply and deploy order (only after G1–G4)

1. Freeze SPA deploys; announce the window.
2. Take and verify the Singapore backup; record timestamp, ciphertext SHA-256 and TOC check.
3. Apply the 23 migrations one file at a time, recording each exit status; stop on first error.
4. Run the post-apply queries in checklist §4.3 (23 new rows for 108 total, new tables/columns, 11 permission
   keys, the three new keys `allowed = false`).
5. Confirm Super Admin sign-in and that `require_privileged_mfa()` rejects AAL1.
6. Merge the approved SHA into `main`; let CI and Vercel build it.
7. Verify both official domains serve the new bundle; run the non-destructive live smoke.

## 5. Verification evidence

Filled from the final release candidate run. Local evidence is recorded in
`docs/PHASE4_RELEASE_CHECKLIST.md` §7. Browser evidence is recorded in
`tests/e2e/README.md` and the final CI run links. Production evidence is added only after the
approved deploy.

**Batch 07 local re-run (2026-12-11).** Nine SQL smokes passed; the full Playwright suite passed
17/17 in 3.4 min after the documented synthetic seed reset; the `admin-user-ops` password-recovery
E2E passed individually in 15.4 s with `APP_URL=http://127.0.0.1:5173`; `npm run build`, the 63
Django tests, the 14 RBAC authorization cases, the Python permission matrix and the MFA assurance
smoke all passed. The first attempt's three failures were fixture issues (ambiguous finance
locator, constant duplicate registration, same-day attendance state), fixed in the specs and
re-run clean. Exact detail: `docs/PHASE4_RELEASE_CHECKLIST.md` §7 and `docs/PROGRESS.md`.

Browser result on the prior release candidate: five Playwright specs (super_admin, ceo, manager,
employee, client) passed against the local Supabase stack — real login form, first-time TOTP
enrollment, all eleven staff routes, the seeded project/task/asset, the inactive attendance
policy, the manager's denied review inbox, and the client's exact rejection message. Two
consecutive runs were green (46.9 s, then 47.8 s) with no reseed in between and zero uncaught
page errors. The only HTTP failures were the expected local legacy-Django-bridge probes
(`csrf` 404, `logout` 501) and, in the client spec, the transient pre-rejection `projects` 401.

CI and preview verification for `7488957` is **not observable from the release device**: the
repository is private and there is no authenticated `gh` CLI or API token there. The owner must
confirm the `CI`, `Supabase CI` and Vercel preview results for `7488957` before issuing G1; the
local gates in this document are already green.

## 6. Release identity

| Item | Value |
|------|-------|
| Branch | `integration/master-system` |
| Release candidate SHA | `7488957` (documentation-only commits may follow) |
| Base `origin/main` | `e86f837` (Phase-4 base `680b412`; main since added only the Jekyll workflow). Merge check: clean, no conflicts. |
| Supabase project | Singapore `rtlmuclxvwdmoziwnzri` (unchanged) |
| Official domains | `https://mementos-app.vercel.app` / `https://mementosadmin.vercel.app` |

## 7. Sign-off

Owner: ____________________  Date: __________  Release SHA: ____________________

Statement: "APPROVE PRODUCTION RELEASE" issued only after G1–G8 are satisfied.
