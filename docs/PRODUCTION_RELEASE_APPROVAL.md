# Production release approval package — Phase 4

Status: **awaiting owner approval. Nothing in this document has been executed against
production.** `main` is unchanged, Singapore is unchanged and the official domains still serve
the pre-Phase-4 bundle.

Release branch: `integration/master-system`. Release candidate SHA is recorded in §6 after the
final verification commit. Authoritative migration/apply detail: `docs/PHASE4_RELEASE_CHECKLIST.md`.
Backup procedure: `docs/SINGAPORE_BACKUP_RUNBOOK.md`.

## 1. What the owner is approving

1. Applying the 14 pending migrations (listed in the checklist §1) to Singapore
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

## 3. Consolidated owner decisions (one request)

These are policy inputs, not code gaps. The release ships every surface below **inactive** until
the owner answers.

1. **Attendance policy** — staff cohort, work window, breaks, weekends, holiday calendar,
   geofence radius/accuracy, denied-location handling, raw-coordinate retention. No policy is
   seeded; late/absence/KPI logic stays dormant until one is published.
2. **Attendance review and KPI scope** — who may review corrections and approve leave/WFH/trip,
   who sees team KPI and history, and which event/report inputs count toward personal KPI.
3. **Permission activation** — whether to enable `attendance.review`,
   `attendance.request.approve` and `kpi.team.read` for `ceo`, `manager` or `employee`.
   They default to `allowed = false`; `client` is always denied; `super_admin` retains the
   implicit grant.
4. **Purchasing rules** — purchase ceiling and above-ceiling handling, rental eligibility/terms,
   durable vs consumable classification, abandoned staged-receipt retention.
5. **MFA policy** — effective policy text and whether the current all-roles AAL2 session gate is
   the final policy.
6. **Finance placement and private evidence access** — where non-project expenses are accessed
   and who may read `finance-evidence`.
7. **Visual signoff** — final Figma exports and logo provenance (D1) for pixel signoff.

## 4. Apply and deploy order (only after G1–G4)

1. Freeze SPA deploys; announce the window.
2. Take and verify the Singapore backup; record timestamp, ciphertext SHA-256 and TOC check.
3. Apply the 14 migrations one file at a time, recording each exit status; stop on first error.
4. Run the post-apply queries in checklist §4.3 (14 rows, new tables/columns, 11 permission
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
