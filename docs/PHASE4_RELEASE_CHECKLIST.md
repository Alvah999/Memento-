# Phase 4 release candidate and production migration checklist

Status: **local-only and verified on 2026-12-11. Nothing below has been executed against
production.** Every step requires explicit owner approval; `main` is not promoted and the
official domains are not redeployed by this checklist alone.

## 1. What ships

Application: `integration/master-system` (all Phase 1–4 commits). Backend target:
Supabase Singapore `rtlmuclxvwdmoziwnzri`. Django remains a local/admin fallback.

23 pending migrations, in filename order (the last 23 after the 85 native migrations already
live on Singapore):

| # | Migration | Scope |
|---|-----------|-------|
| 1 | `20261209071120_batch2_signup_mfa_and_task_hierarchy.sql` | signup MFA, task hierarchy |
| 2 | `20261209072654_batch2_project_intake_and_edits.sql` | project intake + inline edits |
| 3 | `20261209074001_batch2_task_lifecycle.sql` | task lifecycle |
| 4 | `20261209074920_batch2_task_tree.sql` | task tree |
| 5 | `20261209075350_batch2_task_insert_order.sql` | task insert order |
| 6 | `20261209080911_batch3_workspace_dashboard_people.sql` | dashboard note, directory |
| 7 | `20261209080912_batch3_internal_equipment_purchases.sql` | equipment registry/bookings |
| 8 | `20261209081223_batch3_attendance_kpi.sql` | attendance + personal KPI |
| 9 | `20261209081225_batch3_purchase_receipt_workflow.sql` | purchase receipts, `finance-evidence` bucket, ledger |
| 10 | `20261209084136_batch3_policy_validation_and_location_expiry.sql` | policy validation, `pg_cron` location expiry |
| 11 | `20261210090000_phase4_attendance_actions_and_requests.sql` | 9-action clock, requests, 11-key RBAC catalog |
| 12 | `20261210091000_phase4_attendance_correction_review.sql` | correction review |
| 13 | `20261210092000_phase4_kpi_overtime_team_history.sql` | overtime, team KPI, history |
| 14 | `20261210093000_phase4_equipment_asset_metadata.sql` | asset metadata (5 columns) |
| 15 | `20261210130514_core_workflow_guards_and_chat_notifications.sql` | workflow guards, chat notifications |
| 16 | `20261210131906_atomic_project_completion_and_task_dependency_moves.sql` | atomic project completion, dependency moves |
| 17 | `20261210134819_expose_scoped_task_revision_feedback.sql` | scoped task revision feedback RPC |
| 18 | `20261210141237_operational_ledger_and_kpi_snapshots.sql` | ledger helpers, KPI snapshots |
| 19 | `20261210142625_attendance_session_break_state.sql` | attendance session/break state |
| 20 | `20261210144726_workspace_navigation_trash_and_search.sql` | workspace navigation, Trash, search |
| 21 | `20261211090000_batch6_attendance_policy.sql` | attendance policy: overtime approval, location flags, two-stage requests, CEO-only reviews, holidays |
| 22 | `20261211100000_batch65_task_assignment.sql` | employee-specific task assignment: assignment history, collaborators, draft activation gating, activation notices, assignment summary |
| 23 | `20261211110000_batch7_remaining_business_policies.sql` | general expenses, CEO-direct purchase approval, receipt access and seven-day expiry, external rentals disabled, equipment duplicate guard, team KPI role binding and audited KPI corrections |

All are additive: new tables, functions and columns. No existing table is dropped and no
existing row is rewritten. Changes to existing functions are `create or replace` with
superset signatures, except `rpc_save_equipment_asset`, which changes its parameter list —
callers must be on the Phase-4 frontend build.

## 2. Preconditions

- [ ] Owner gives explicit written approval for the production migration and deploy.
- [ ] Latest Singapore backup exists and its restore has been verified
      (see `docs/SINGAPORE_BACKUP_RUNBOOK.md`).
- [ ] `pg_cron` extension is enabled on Singapore **before migration #10
      (`20261209084136_batch3_policy_validation_and_location_expiry.sql`) runs**. The migration's
      `DO` block schedules `mementos-attendance-location-expiry` only if the extension already
      exists; enabling it afterwards leaves no job, and every policy carrying `retention_days`
      keeps raising `location_retention_unavailable` because validation requires an **active**
      `cron.job` row. Enabling the extension after apply requires scheduling that job manually.
- [ ] `finance-evidence` bucket does not already exist (the migration inserts it with
      `public = false`, 10 MiB limit, PDF/JPEG/PNG/WebP). If it exists, the migration aborts.
- [ ] Super Admin `aaminkhuslen@gmail.com` and all memberships are unchanged.
- [ ] No `VITE_DATA_BACKEND` change is needed: production already runs the Supabase adapter.
- [ ] Staging/local rehearsal passed (section 3) on the same commit.

## 3. Staging rehearsal

1. Apply the full `supabase/migrations/` directory to an isolated stack from the release commit;
   `supabase db reset` must complete with no error (108 files today: 85 native + 23 pending).
2. Run every file in `supabase/tests/` under `psql -v ON_ERROR_STOP=1`; all nine must pass.
3. `cd frontend && npm ci && npm run build` — typecheck must pass.
4. `cd backend && .venv/bin/python manage.py test apps.domain apps.accounts config` — 63 pass;
   `makemigrations --check --dry-run` reports no changes.
5. `node scripts/test_rbac_authz.mjs`, `python3 scripts/test_rbac_matrix.py` and
   `node frontend/scripts/mfa-assurance-smoke.mjs` pass.
6. Browser walkthrough in Supabase mode: login + MFA → `/people`, `/attendance`, `/equipment`,
   `/kpi`; clock in/out, request, review, KPI detail/history, asset metadata round-trip.
7. Edge runtime for password recovery: copy `supabase/functions/.env.example` to
   `supabase/functions/.env` (gitignored) and set `APP_URL` to the local SPA origin
   (`http://127.0.0.1:5173`). Restart with the Edge Runtime enabled and confirm the variable is
   inside the running `supabase_edge_runtime` container. Without it the `admin-user-ops` recovery
   link targets the production fallback and the local recovery E2E fails. Commit only
   `.env.example`; never commit `.env`.

## 4. Production apply procedure

1. Announce the window; freeze SPA deploys.
2. Apply the 23 migrations in order with the Supabase CLI (`supabase db push`) or the SQL
   editor, one file at a time, recording each exit status. Stop on the first error.
3. Verify: `select count(*) from supabase_migrations.schema_migrations` shows all 108; key
   tables (`attendance_requests`, `attendance_corrections`, `kpi_monthly_snapshots`,
   `equipment_assets` new columns) exist; `select * from public.rbac_permission_catalog()`
   returns 11 keys; `select * from public.role_permissions where permission in
   ('attendance.review','attendance.request.approve','kpi.team.read')` returns rows with
   `allowed = false`. Batch 06 objects: `attendance_events` has `location_status`,
   `location_failure` and `review_status`; `attendance_requests` has `manager_decided_by`;
   `mongolian_public_holidays(2026)`, `workspace_is_holiday(uuid, date)`,
   `rpc_attendance_location_inbox()`, `rpc_attendance_location_resolve(uuid, text, text)` and
   `rpc_publish_attendance_policy(jsonb)` exist; `attendance_locations` has no new rows.
   Batch 07 objects: `rpc_post_general_expense`, `rpc_general_expenses`,
   `workspace_receipt_access`, `rpc_expire_abandoned_receipts`, `rpc_kpi_workspace`,
   `rpc_kpi_team`, `rpc_kpi_history`, `rpc_kpi_correct` and `rpc_kpi_corrections` exist;
   `purchase_requests` has `receipt_expires_at` and `receipt_expired_at`;
   `kpi_snapshot_corrections` exists; `external_rentals_disabled` is raised by
   `rpc_record_external_rental` and `rpc_configure_purchasing(true)`.
4. Confirm the Super Admin can still sign in and that `require_privileged_mfa()` rejects AAL1.
5. Deploy the Phase-4 frontend build to the official domains.
6. Browser walkthrough against production with an AAL2 Super Admin, then a Manager and an
   Employee account.

## 5. Post-apply configuration (owner decisions, not migrations)

- Enable `attendance.review` / `attendance.request.approve` / `kpi.team.read` per role only
  after the owner records the decision in `docs/DECISIONS.md`. They ship disabled for the three
  configurable roles (`ceo`, `manager`, `employee`); `client` is always denied and `super_admin`
  keeps the implicit catalog-wide grant that `has_permission()` gives it for every permission.
  Treat "disabled" as "no resettable role can use the surface", not "nobody can".
- Publish the first attendance policy through **Attendance → Policy**. No policy is seeded; the
  KPI, late/absence and geofence logic stays inactive until one is published. Do not invent
  values: work window, weekends, holidays, tracked users and KPI weights are owner inputs.
- Location retention stays off unless `pg_cron` is enabled and the expiry job is active.
- Set purchase classifications only if the owner approves them. External rentals are disabled by
  Batch 07 and `rpc_configure_purchasing` refuses to re-enable them.

## 6. Rollback

- Migrations are additive, so an application-only rollback (redeploy the previous SPA bundle)
  is safe; the new tables and columns simply go unused.
- One signature change: `20261210093000_phase4_equipment_asset_metadata.sql` drops the
  four-argument `rpc_save_equipment_asset(uuid, uuid, text, bigint)` and keeps only the
  nine-argument version. **This is not a rollback hazard:** the new parameters are trailing
  and defaulted, so three- and four-argument calls (named or positional) resolve to the
  nine-argument function. Verified empirically against the migrated local schema; the batch-3
  build's 3/4-argument calls still work. Only builds that pass the new metadata arguments
  require the migrated database, which is the intended forward order. PostgREST must reload its
  schema cache after the DDL (Supabase's event trigger does this normally).
- To retire a Phase-4 function, redeploy the previous migration body; do not drop tables that
  already contain user data.
- The `finance-evidence` bucket and its private policies are the only storage change; leave the
  bucket in place on rollback.

## 7. Verification log (release candidate, 2026-12-11)

**Batch 07 local re-run (2026-12-11).** On the local stack with 108 applied migrations, the
`supabase/functions/.env` `APP_URL=http://127.0.0.1:5173`, Edge Runtime enabled and the synthetic
`tests/e2e/seed.sql` applied:

| Gate | Result |
|------|--------|
| Nine SQL smokes (`psql -X -v ON_ERROR_STOP=1`, incl. `batch7_business_policies_smoke.sql`) | 9/9 pass |
| Full Playwright suite (`npx playwright test --reporter=line`, 1 worker) | **17/17 pass in 3.4 min**; zero console/page errors and no unexpected HTTP failures |
| `admin-user-ops` password-recovery E2E individually | pass in 15.4 s |
| Frontend `npm run build` | pass (existing chunk-size warning only) |
| Django `apps.domain apps.accounts config` | 63 pass in 15.0 s |
| `scripts/test_rbac_authz.mjs` (14 cases) / `test_rbac_matrix.py` / `mfa-assurance-smoke.mjs` | pass / pass / pass |
| Batch 06.5 surfaces (overlays, date formatting, Kanban, Gantt, Calendar drag-and-drop, individual assignment) | covered again by the full suite; pass |

The first full-suite attempt had three test-fixture failures, none an application regression: the
finance spec's category-input locator became ambiguous with the new general-expense form (now
scoped by heading), the equipment spec reused `REG-TEST`, which the new duplicate-registration
guard correctly rejects (now unique per run), and the attendance spec requires a freshly seeded
day (same-day reruns already carry an overtime declaration). After the documented seed reset and
the two spec fixes, the full suite was green.

CI and Vercel preview verification for `7488957` is not observable from the release device (the
repository is private and there is no authenticated `gh` CLI or API token there). The owner must
confirm the `CI`, `Supabase CI` and preview runs for `7488957` before issuing G1; the local gates
above are green.

### Prior release-candidate run (2026-12-10)

Release candidate code: `integration/master-system` @ `7488957` (Batch 07). Documentation-only
commits may follow it. It builds on `dcd4422` (five-role verification),
`a46d4f5` (evidence), `1d79d53` (Phase 4) and `93b7c88` (hardening), on base `680b412`.
`origin/main` has since advanced to `e86f837` (only `.github/workflows/jekyll-gh-pages.yml`);
the branch merges against it with no conflicts. The release commit adds the browser E2E
harness, the cross-brand isolation smoke and the `Login.tsx` client-rejection message fix.
Documentation-only commits may follow the code SHA.
The earlier
`a1ef691`/`c9c0d92` pair was rewritten only to correct the Git author identity; the trees are
identical and the old SHAs are no longer on the branch. Vercel blocked those commits because
their author email was not a verified GitHub account. Repo-local identity is now
`aaminkhuslen <aaminkhuslen@gmail.com>`.

| Gate | Result |
|------|--------|
| `supabase db reset --local` (99 migrations + seed) | pass |
| SQL smokes under `ON_ERROR_STOP=1` (7 files, incl. `phase4_attendance_smoke.sql`, `cross_brand_isolation_smoke.sql`) | pass |
| Five-role defaults in `phase4_attendance_smoke.sql` (ceo/manager/employee inactive, super_admin implicit, client denied) | pass |
| Frontend `npm run build` (typecheck + Vite) | pass |
| Django `apps.domain apps.accounts config` | 63 pass |
| `makemigrations --check --dry-run` | no changes |
| `scripts/test_rbac_authz.mjs` / `test_rbac_matrix.py` / `mfa-assurance-smoke.mjs` | pass |
| Browser E2E, five roles, real login + TOTP + every staff route (local Supabase) | 5 passed in 46.9 s; rerun 47.8 s; uncaught page errors 0 for every role |
| E2E network guard (`expectCleanNetwork`) | only the legacy Django-bridge probes (`csrf` 404, `logout` 501) plus the client pre-rejection `projects` 401 |
| E2E MFA idempotency (cleanup via `GET /auth/v1/user` + AAL2 delete) | second full run passed without reseeding |
| GitHub `CI` run [48469781087](https://github.com/Alvah999/Memento-/actions/runs/48469781087) @ `1d79d53` | success |
| GitHub `Supabase CI` run [48469781276](https://github.com/Alvah999/Memento-/actions/runs/48469781276) @ `1d79d53` | success |
| GitHub `CI` run [48470663460](https://github.com/Alvah999/Memento-/actions/runs/48470663460) @ `dcd4422` | success |
| GitHub `Supabase CI` run [48470663481](https://github.com/Alvah999/Memento-/actions/runs/48470663481) @ `dcd4422` | success |
| Vercel `mementos-admin` status @ `dcd4422` | success — [deployment](https://vercel.com/aaminkhuslen-gmailcoms-projects/mementos-admin/G5gaxkRawyCykB9FkTN6wd1XTSnt) |
| Vercel `memento-os-api` status @ `dcd4422` | success — [deployment](https://vercel.com/aaminkhuslen-gmailcoms-projects/memento-os-api/BwsSkRW9ZKDRL7VKneuVX4cWCuHU) |
| GitHub `CI` / `Supabase CI` / Vercel previews @ `dc6f519` | pending owner verification at the time; superseded by the Batch 07 candidate `7488957` above. |
| Official domains `mementos-app` / `mementosadmin` | unchanged (still serving `assets/index-CWTn-_y7.js`) |
| Singapore production schema | unchanged; batch-2/3/4 tables still absent (`PGRST205`) |
| Production migration applied | **not run — awaiting approval** |
| Production deploy | **not run — awaiting approval** |
