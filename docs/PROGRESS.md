# Progress Log

## 2026-12-12 (PT) — Batch 06.6 projects and tasks

- **Scope.** On `integration/master-system` from `5cf31e1`. Project list, Kanban, Gantt, calendar and dashboard open the existing project detail in an overlay (`?project=`) and keep `/projects/:id`. Proposed expense budget is a new `project_finances.expense_budget` column, not `contract_amount`. User-facing absolute dates use YY.MM.DD in Asia/Ulaanbaatar. Project Kanban drops open the overlay for a legal transition and do not change status by themselves. The Gantt header is the selected month's day numbers. Calendars show a project only on its start and finish days; a task drag shifts both dates; a project drag moves one edge.
- **Verification.** `frontend/tests/batch66-schedule.test.ts` passed 5/5. `npm run typecheck` passed. Local Docker and Supabase were not available, so the SQL smoke, Playwright suite, migration ledger and visual captures were not run. Production was not touched. This slice is not a release GO.

## 2026-12-11 (UTC) — Batch 07 remaining business policies

- **Scope.** Implemented the remaining owner-approved Finance, Purchasing, Equipment, KPI,
  permission/MFA and password-reset-environment items in one additive migration,
  `supabase/migrations/20261211110000_batch7_remaining_business_policies.sql`, plus the existing
  SPA surfaces. No table or row was dropped or rewritten; existing history, the Ventura reference,
  `main` and Singapore were untouched.
- **Finance.** General expenses are organization-wide, Manager+/AAL2, idempotent and audited
  (`rpc_post_general_expense`, `rpc_general_expenses`) and appear in the Finance page. Financial
  evidence is readable by CEO/Super Admin at AAL2 and by the Manager who recorded the upload;
  `rpc_purchase_workspace` withholds `receipt_path` from other readers.
- **Purchasing and equipment.** The CEO decides `submitted` requests directly and forwarding is
  refused. Recording starts a seven-day `receipt_expires_at`; the audited, idempotent
  `rpc_expire_abandoned_receipts` deletes the unsubmitted evidence, returns the request to
  `approved` and stamps `receipt_expired_at` (pg_cron hourly when available). External rentals are
  permanently disabled. A trigger rejects prospective duplicate serial or registration numbers on
  non-archived assets; consumables remain expenses.
- **KPI.** Ventura formulas are unchanged. Team reads are CEO/Super Admin only regardless of the
  `kpi.team.read` permission; employees read only their own snapshot. `kpi_snapshot_corrections` is
  append-only with actor, reason and before/after values, and `rpc_kpi_history` applies the latest
  correction without rewriting the snapshot.
- **Password-recovery environment.** Documented `supabase/functions/.env.example` with
  `APP_URL=http://127.0.0.1:5173`; the `.env` copy stays gitignored. The local stack was restarted
  with the Edge Runtime, `APP_URL` was confirmed inside the running container, and the previously
  failing `admin-user-ops` password-recovery E2E passed individually in 15.4 s.
- **Execution.** All nine SQL smokes passed under `psql -X -v ON_ERROR_STOP=1`, including
  `batch7_business_policies_smoke.sql`. After applying the documented synthetic
  `tests/e2e/seed.sql` reset, the full Playwright suite passed **17 of 17 in 3.4 min** with zero
  console, page or unexpected HTTP errors. `npm run build` typechecked and built cleanly (existing
  chunk-size warning only). Django passed 63 tests in 15.0 s; the RBAC authorization script passed
  14 cases, the Python matrix passed, and the MFA assurance smoke passed.
- **Test-fixture adjustments.** The first full run had three test-side failures, all fixed without
  changing application behaviour: the new "Ерөнхий зардал" form made the finance spec's
  `input[name="category"]` locator ambiguous (now scoped to the "Зардал" heading); the equipment
  spec reused the constant registration `REG-TEST`, which the new duplicate guard correctly
  rejects (now unique per run); and the attendance spec expects a fresh seeded day (same-day
  reruns leave an overtime declaration), so the documented seed reset precedes a full run.
- **Migration count.** The ledger holds 108 applied versions, the last being `20261211110000`.
  Singapore has 85, so the pending release set is 23. Release documents were reconciled from
  107/22 to 108/23.
- **Batch 07 GO for the tested local workflows.** Production remains gated: no `main` merge, no
  Singapore change and no promotion. Still open: numeric geofence parameters, the attendance
  policy per environment, general-expense scope confirmation, purchase-ceiling handling, the lunar
  holiday source, self-approval/escalation rules and visual signoff (D1).

## 2026-12-11 (UTC) — Batch 06.5 employee-specific task assignment

- **Scope.** Implemented the approved manager, employee, monitoring and CEO-review workflows in one additive migration, `supabase/migrations/20261211100000_batch65_task_assignment.sql`. Existing tasks, assignments, projects and notifications keep their rows and history; new columns are defaulted, a new append-only `task_assignment_events` table records history, and the changed RPCs are supersets of their previous signatures. The MEMENTOS layout, navigation and Ventura were not modified.
- **Manager workflow.** The project intake form now selects employees with a search field that matches name and job title and shows each candidate's current workload, and builds one task per row with its own assignee, deadline, priority, description, checklist and required-deliverable flag. One task has exactly one primary assignee, any number of collaborators and any number of tasks per employee. A "Оноогдоогүй ажил" section lists tasks without an assignee, and the assignment/workload summary ("Оноолт ба ачааллын хураангуй") shows people, tasks, assigned/unassigned counts, per-person workload and the proposed budget before submission. `rpc_task_reassign` and `rpc_task_set_contributors` write the reassignment and collaborator history; a manager can reassign without losing prior rows.
- **Draft gating.** Intake drafts create assignments as inactive data only: no employee notification is emitted while the project is `planned`, and the employee cannot see the draft project. `rpc_project_approve` (and the approval decision path) emits one `project-active` notification per member and one `activated` history row per assigned task when the CEO approves. Re-approval is idempotent, so no duplicate notices are sent.
- **Employee workflow.** `MyTasksPanel` renders assigned tasks on the Dashboard and in Projects & Tasks, grouped Today, Upcoming, Overdue, In Progress, Under Review and Completed, each task in exactly one bucket, with project context, deadline and remaining-time label. Opening a row shows the existing `TaskDrawer` overlay in place, so the employee never leaves the page. The drawer allows the authorized status transitions, checklist completion, deliverable upload, comments and submission for review; assignment, budget and deadline edits are hidden and refused. Employee-initiated `rpc_task_reassign` returns 403.
- **Manager monitoring.** The Tasks workspace groups rows by employee, adds an employee filter to the list, Kanban, Gantt and Calendar views, shows per-person open, completed, overdue and estimated-hour workload, and preserves submission and revision history in the drawer.
- **CEO review.** The existing approval overlay now loads `rpc_project_assignment_summary` and shows all authorized project details, each employee's assignments, deadlines, unassigned tasks and the proposed budget in the same overlay. CEO-only approval is unchanged; managers and employees still cannot approve projects.
- **Security.** Reads and writes enforce project and organization membership at the RLS and RPC layers: `task_assignment_events` is readable only through `can_view_project`, collaborators must be project members in the same organization, and cross-brand task, history and member reads are denied. No assignment is activated before CEO approval.
- **Execution.** `supabase/tests/batch65_task_assignment_smoke.sql` passed on the working stack: intake validation, task/collaborator creation, draft silence, activation on approval, reassignment history, contributor changes, unassigned visibility, assignment summary math and the role/membership denial surface. `frontend/tests/e2e/batch65-assignment.spec.ts` ran the complete Manager → CEO approval → Employee execution → Manager review workflow against real local database records: the manager submitted a two-task intake for one employee with a manager collaborator; the CEO reviewed the overlay and approved; the employee started the task in My Tasks on the Dashboard, completed the checklist, commented and submitted; the manager approved the submission; notifications, membership, history and denial checks were verified through both the UI and the RPC/REST surface, with zero console or page errors. The full local Playwright suite then passed 16 of 17 in 2.8 min after a fresh seed; the remaining failure is the pre-existing `admin-user-ops` edge-function 503 (the documented local stack runs without `edge-runtime`), unrelated to Batch 06.5. `npm run build` typechecked and built cleanly.
- **Migration count.** The ledger now holds 107 applied versions, the last being `20261211100000`. Singapore has 85, so the pending release set is 22.
- **Batch 06.5 GO for the tested local assignment workflows.** Production remains gated: no `main` merge, no Singapore change and no promotion. Numeric geofence parameters, the attendance policy per environment and visual signoff (D1) still require owner action.

## 2026-12-11 (UTC) — Batch 06 attendance policy implementation

- **Scope.** Implemented the nine owner-approved attendance policies from [BATCH05_POLICY_RECONCILIATION.md](BATCH05_POLICY_RECONCILIATION.md) in one additive migration, `supabase/migrations/20261211090000_batch6_attendance_policy.sql`. No existing table was dropped, no row was rewritten, historical events keep `review_status = 'none'`, and the policy applies to events and requests created after it is published. Ventura, the SPA layout and navigation were not modified.
- **Cohort and schedule.** Employee, Manager and CEO register attendance; publishing a policy now rejects any tracked user outside that cohort. The approved Mon–Fri 10:00–19:00 shift, 13:00–14:00 break, weekends and Asia/Ulaanbaatar dates flow through the existing policy table, so no schedule is hard-coded.
- **Holidays.** `mongolian_public_holidays(year)` derives the fixed statutory dates and `workspace_is_holiday(org, day)` combines them with the policy array and `public.holidays`. Lunar festival dates were not invented; they remain owner-supplied through the company calendar.
- **Overtime.** Added an `overtime` request kind decided by a Manager (Super Admin final only where policy allows); self-approval is refused before any role check. KPI counts overtime minutes only inside an approved interval; the same shape without approval scores nothing.
- **Geolocation.** Reused Ventura's haversine and `max_accuracy_m` check unchanged, requested only for office clock-in and clock-out. The clock RPC verifies in memory and persists only `location_status` and `location_failure` — no `attendance_locations` row is created, so coordinates are discarded after verification.
- **Location failure.** Unavailable, denied, low-accuracy and out-of-radius fixes no longer block attendance. The event is recorded with `review_status = 'pending'`, the actor sees a notice or the day-row "Location review pending" badge, and the flag is queued in the CEO-only location inbox.
- **Reviews.** Attendance corrections and location flags are CEO-only with self-decision refused. Leave, WFH, business trips and overtime use recorded stages: Manager review first, then CEO final approval; the CEO cannot skip the Manager stage and no role can review its own request.
- **Escalations.** Cases with no approved rule — a CEO's own request or correction, a Manager's own request, a stage with no eligible role — stay pending. They remain visible to the requester, never appear in an unauthorized reviewer queue, and cannot be force-transitioned.
- **Execution.** `supabase/tests/phase4_attendance_smoke.sql` passed twice — once on the working stack and once after a full reset — covering schedule/break math, holidays, approval-gated overtime, the clock state machine, two-stage requests, unresolved escalation, CEO-only corrections and location flags, no coordinate storage, policy-publish validation and the authorization surface. On a database freshly replayed from all 106 migrations and the E2E seed, `frontend/tests/e2e/business-ops.spec.ts` passed 8 of 8 in 5.8 min with zero console errors, including the attendance case (failed/denied geolocation, break and overtime state, personal-only KPI), the project completion flow and the purchasing flow. The manager and employee role specs passed 2 of 2 in 1.6 min on the same clean stack with zero console errors. A first full run on the used fixture failed the attendance and project cases because the attendance day already carried an overtime declaration and prior project state; both pass after the reset, so the failures were fixture pollution, not regressions. The attendance case therefore expects a fresh seeded day per full run.
- **Migration count.** The ledger now holds 106 applied versions, the last being `20261211090000`. Singapore has 85, so the pending release set is 21 (the release approval and checklist counts were corrected from the stale 14).
- **Batch 06 GO for the tested local attendance workflows.** Production remains gated: no `main` merge, no Singapore change and no promotion. Numeric geofence parameters and the attendance policy per environment still require owner action before activation.

## 2026-12-11 (UTC) — Batch 05 owner policy reconciliation

- **Scope.** Documentation only. The owner approved 21 attendance, KPI, purchasing, finance, MFA and UI policies. No schema, RLS, RPC, frontend or test file was changed, and no policy was activated.
- **Deliverable.** Added [BATCH05_POLICY_RECONCILIATION.md](BATCH05_POLICY_RECONCILIATION.md) with the policy-to-implementation matrix, exact file/line conflicts, dependencies, preserved behaviour and unresolved edge cases.
- **Conflicts recorded for a later batch.** Overtime is self-declared rather than Manager-approved; a location failure blocks the event instead of allowing it with a review flag; correction review is permission-based rather than CEO-only; leave/WFH/trips have one decision stage instead of Manager review plus CEO final; purchases still require Manager forwarding before CEO approval; finance-evidence reads are Manager-broad rather than CEO/Super Admin only; general expenses are project-scoped; abandoned receipts never expire; team KPI is permission-shaped rather than CEO/Super Admin only; frozen KPI months have no audited correction path; test fixtures use synthetic 09:00–18:00 shifts.
- **Already met.** Ventura KPI formulas, Manager self-verification of their own uploads, disabled external rentals by default, durable-to-Equipment and consumable-to-expense classification, mandatory signup MFA with AAL2 protected-action assurance, and the current MEMENTOS UI as authoritative.
- **Dependencies and open items.** No attendance or purchasing policy is seeded. Numeric office geofence parameters, the holiday calendar source, self-approval and Manager/CEO escalation, historical-KPI correction authority, receipt-cleanup start, general-expense scope and asset signoff remain open in [DECISIONS.md](DECISIONS.md).
- **Docs updated.** `DECISIONS.md`, `PRODUCTION_RELEASE_APPROVAL.md` §3, `REQUIREMENTS_TRACEABILITY.md` and `PROGRESS.md`. Production remains gated and unchanged; the release candidate still enforces the conflicting rules and must not be described as policy-complete.

## 2026-12-10 (UTC) — Batch 4 system-wide closure

- **Recovered baseline.** Started from `20d8a9f46ef5673c161aea9a95e095f847ba8a8e` on a clean `integration/master-system` worktree. GitHub's integration ref was independently confirmed at `65495cb7c710977fbbe1eb524829ce8c72b48bb4`.
- **Workspace.** Restored Calendar and Finance to the approved Home, Work, Ops, Team and Settings structure. Finance follows the existing permission. The Super Admin console remains separate, and Contextual Calendar, Expenses and existing deep links remain available. No active Work Direction catalog or route was present in the application. Client workspace exclusion remains in force.
- **Scoped operations.** Search uses caller RLS for brands, projects and tasks. Notifications persist acknowledgement and refresh the shell badge. Brand selection persists by account, and organization changes and brand creation are audited. Configuration reports failed organization loads while personal preferences remain usable.
- **Materials and audit.** Added recoverable Trash only for approved operational Materials. Repairs reuse the existing archive flag and Storage controls, block removal of linked evidence, preserve historical archives and remove the hard-delete path for Materials from the admin console. The Audit History page uses the existing Super Admin scope with session MFA.
- **Account management.** The role matrix uses a write-capable transaction for legacy initialization. Manager brand grants and profile role changes are atomic. Password changes preserve the AAL2 session, and session revocation uses the selected staff member's Auth sessions. Registration approval and mailbox tests use synthetic accounts. The oldest test organization is set by the fixture because registration already uses that selection rule.
- **Execution.** The unlinked Windows Supabase stack replayed all 105 migrations, and stored versions matched the repository inventory. All seven SQL checks passed with `psql -X -v ON_ERROR_STOP=1`. Chromium passed 16 of 16 in 4.5 min. The native production build and its typecheck passed with the existing Vite chunk-size warning (1,261.73 kB minified). Django passed 63 tests in 21.852 s and reported no migration drift. The standalone checks passed 14 RBAC cases, the Python permission matrix and MFA assurance. Local security advisors returned zero errors and five existing mutable search-path warnings. Dark Mongolian desktop and 390 px mobile captures were reviewed.
- **Supplemental Admin check.** Chromium passed the extended case in a 26.6 s run, including all seven Admin rail links, synthetic staff suspension and restoration, a rejected token refresh after session revocation, and exactly one recovery and revocation audit entry for the target account.
- **Release conditions.** Hosted delivery and Vercel/Singapore release checks require owner authorization. The local test mailbox is separate from the hosted provider. Exact visual signoff remains open.
- **Batch 4 GO for the tested local workflows.** Production remains gated. If the frontend must be rolled back, retain the additive migration and the existing material archive and audit records.

## 2026-12-10 (UTC) — Batch 3 operational workflows

- **Reference.** Ran Ventura's standalone functional fixtures read-only. Compared attendance events, geofence behavior, work and attendance KPI inputs, and the reservation and receipt workflow with the existing native modules. MEMENTOS screens and navigation were preserved.
- **Fixed.** Finance sends a stable key for a pending ledger operation and shares reversal-aware Postgres balances with project detail. Unauthorized staff see no ledger forms. Equipment reports database collision errors and guards against simultaneous form submissions. Attendance resets break state at shift boundaries, displays logged hours for office, WFH and business trips, and shows the stored correction decision note. Closed-month KPI freezes the score and daily detail on the first personal or team read and refreshes history after a personal calculation. Legacy snapshots retain their scores without reconstructing unrecorded detail.
- **Coverage.** Extended existing operations and role cases for income, duplicate submits, brand filtering, asset edits and timeline movement, receipt replay and private Storage, scoped directory reads, and synthetic geofenced attendance. The expanded SQL fixtures cover financially invalid and duplicate transitions, reservation collisions and version conflicts, authorized staff and multi-brand changes, leave and WFH, correction reviews, and cross-session frozen KPI snapshots.
- **Execution.** The isolated Windows stack replayed all 104 migrations with matching migration versions. All seven SQL checks passed with `psql -X -v ON_ERROR_STOP=1`. The full Chromium run passed 13 of 13 in 3.6 min. The native production build and its typecheck passed with the existing Vite chunk-size warning (1,251.63 kB minified). Django passed 63 tests in 34.561 s and reported no migration drift. The standalone checks passed 14 RBAC scenarios, the Python RBAC matrix and MFA assurance. Ventura's read-only logic audit passed all 26 groups. Local security advisors returned zero errors and five existing mutable search-path warnings.
- **Owner configuration.** No live attendance or purchasing policy was activated. Production staff cohorts, shift and holiday rules, location accuracy and retention, review and team KPI permissions, purchase limits, classifications, rentals, receipt retention and non-project routing remain in `DECISIONS.md`.
- **Batch 3 GO for the tested local workflows.** Production release remains gated on owner approval and required release checks. Full responsive, bilingual and exact visual signoff remain open.

## 2026-12-10 (UTC) — Batch 2 core workflows

- **Projects.** Reused draft autosave and atomic intake. The browser case reopens the saved roster across reload, verifies Manager denial and CEO return/approval, edits the returned project, checks explicit approval after a Kanban drop, resizes both Gantt dates and follows completion review, revision, resubmission, final completion and archive. The completion RPC rolls back its transition and audit if evidence linking fails. Completed projects appear in Kanban and archived projects remain discoverable through the existing filter.
- **Tasks.** Reused the task drawer, versioned deliverables and Approvals. Added RLS-scoped prerequisites, cycle checks across the dependency graph and task hierarchy, and gates for blocked transitions and unfinished subtasks. The drawer reads the existing approval reason through a scoped RPC so an assignee can act on revision feedback. The browser case checks assignment, priority editing, parent and subtask behavior, denied start and approval, file delivery, reviewer feedback, resubmission and completion across two sessions.
- **Calendar, chat and Materials.** Calendar uses the same native rows for its feed and editors, including subtasks. The project picker updates when a new-event form opens before data arrives, and recurring creation is transactional. The browser cases verify event drag scheduling, edit, deletion, recurrence and failed-create rollback, plus conversation deep links, live delivery, notifications, read cursors and Materials upload, image preview and byte-for-byte download. Manager and Employee sessions are denied the restricted brand's project, attachment metadata and Storage signing.
- **Execution.** The isolated database replayed all 102 migrations and matched all 102 stored versions. All seven SQL smokes passed under `psql -X -v ON_ERROR_STOP=1`. Playwright passed 12 of 12 in 3.4 min, including a deliberately delayed Calendar feed and the reviewer's recorded reason after reload. The test-only equipment picker adjustment then passed independently with one eligible project (12.2 s) and multiple eligible projects (12.3 s). The native build and its typecheck passed. Vite retained its chunk-size warning at 1,251.59 kB minified. Django passed 63 tests in 33.477 s and reported no model migration drift. The standalone checks passed 14 RBAC scenarios, the Python matrix and MFA assurance. Local security advisors returned zero errors and five existing mutable search-path warnings.
- **Batch 2 GO for tested local workflows.** Three forward migrations and fixture changes were restricted to the unlinked Windows Supabase stack. The changes preserve the existing Client exclusion and staff gates. Exact visual approval, full responsive and bilingual walkthroughs, and mandatory production release gates remain open.

## 2026-12-10 (UTC) — Windows Batch 1 baseline recovery

- **Source and isolation.** Started with a clean `integration/master-system` tree. HEAD, the tracking ref and GitHub all matched `65495cb7c710977fbbe1eb524829ce8c72b48bb4`. Verified example-only dotenv files and loopback test targets without displaying credentials. Recovered Node 22.24.0, Python 3.12.10, the separate `backend/.venv/baseline-py312` environment, 144 locked npm packages, Docker Desktop Linux, Supabase CLI 3.4.0 and Playwright 1.52.0 with Chromium 136.0.7103.25. The unlinked `mementos-baseline-win` stack used a fresh local workdir and a separate mail port. Django used SQLite. No production service or existing account was used.
- **Recovered Claude Code work.** `93b7c88` hardened integration and CI; `1d79d53` added Phase 4 attendance, KPI and equipment workflows; `dcd4422` expanded five-role checks; `a46d4f5` recorded CI and deployment evidence. `dc6f519` added the five-role Playwright harness, visible Client rejection and cross-brand SQL smoke. `332ba4d` and `d85cf5b` recorded the earlier release candidate and upstream ref. `65495cb` added five business-operation cases, cookie-gated Django cleanup, early Client shell denial and fallback Postgres/GoTrue error sanitization. No product code changes were needed for this batch.
- **Executed.** `npm.cmd run typecheck --prefix frontend` and the native-mode `npm.cmd run build --prefix frontend` exited 0. The build required running outside the Windows sandbox after esbuild hit an ancestor-directory access error. Vite warned about mixed static/dynamic imports and a 1,247.86 kB minified JS chunk. Django passed 63 tests in 19.820 s with zero system-check issues, and `makemigrations --check --dry-run` found no changes. The RBAC role script passed 14 cases, and the Python RBAC matrix and MFA assurance scripts exited 0.
- **Native evidence.** All 99 migration versions matched Postgres migration history after the fresh start and base seed. All seven SQL smoke files exited 0 under `psql -X -v ON_ERROR_STOP=1`, including cross-brand isolation. The browser fixture transaction committed. The local CI Auth/Storage smoke created a synthetic user, signed in and resolved its Super Admin membership via `rpc_me`. Storage metadata returned HTTP 400, which meets the existing CI assertion. The browser purchase case separately exercised receipt upload and retrieval.
- **Browser evidence.** `npm.cmd run test:e2e --prefix frontend` passed all 10 cases in six specs twice at 2.0 min each, without reseeding between runs. All 14 observed contexts per run recorded zero console errors, uncaught page errors and failing HTTP responses. After Playwright stopped its server, the standalone loopback frontend returned HTTP 200 and served the local Supabase configuration. See [feature and test inventory](REQUIREMENTS_TRACEABILITY.md#windows-batch-1-baseline) and [Windows commands](../tests/e2e/README.md#windows-powershell-baseline).
- **Batch 1 GO.** No reproducible product defect surfaced in the executed checks. Client access is intentionally denied, and unapproved policy surfaces retain their recorded defaults. Full interaction, localization, responsive and approved-asset coverage is incomplete. Production is **NO-GO** pending final visual references, owner policy decisions and mandatory release gates.

## 2026-12-10 (UTC) — Phase 4 batch-3 completion

- Added four additive migrations (`20261210090000`–`20261210093000`) covering the remaining batch-3 workflows: overtime declaration and calculation, correction review, leave/WFH/business-trip requests with approval, team KPI access, KPI month history and equipment asset metadata. All are prospective, organization-scoped and denied by default.
- RBAC catalog grew to 11 keys: `attendance.review`, `attendance.request.approve` and `kpi.team.read` are materialized for every organization with `allowed = false` for the three configurable roles (`ceo`, `manager`, `employee`). No resettable role is granted by migration; an owner must enable them explicitly. `client` is always denied by `has_permission()` and `super_admin` keeps the implicit catalog-wide grant, as for every other permission. Review and team-KPI RPCs additionally require AAL2 through `require_privileged_mfa()`.
- `rpc_attendance_clock` now handles all nine actions (clock in/out, break start/end, WFH, business trip, leave, overtime start, automatic shift end) with per-(id, org, actor, action) idempotent replay. WFH/leave require an approved request covering the day; geofence checks apply only to clock in/out.
- Attendance requests and corrections implemented as `rpc_attendance_request(_cancel|_decide|_inbox)` and `rpc_attendance_correction(_cancel|_decide|_inbox)` with notification de-duplication keys (`attendance-request:<id>`, `attendance-correction:<id>`), self-decision prevention and `invalid_state` on re-decision.
- KPI personal workspace now returns per-day detail, overtime minutes and elapsed-month snapshots; frozen `kpi_monthly_snapshots` are reused for closed months so retroactive policy cannot disagree with the member's view. `rpc_kpi_team` (MFA + permission) and `rpc_kpi_history` (1–60 months) added.
- Attendance policy publishing stays unapproved and inactive by default: there is no seeded policy, and `validate_attendance_policy_config()` still rejects location retention without `pg_cron` and incomplete `kpi_rules`. The new UI exposes the form with nullable fields rather than inventing defaults.
- Equipment registry gained `category`, `purpose`, `serial_number`, `registration_number` and `value`; `rpc_save_equipment_asset` validates lengths and non-negative value, trims/nulls blanks, bumps `version` on update and raises `edit_conflict` on staleness. Both add and inline-edit forms in `frontend/src/pages/Equipment.tsx` send them.
- Frontend integration for the above lives in `frontend/src/pages/Attendance.tsx` (requests panel, review panel, policy editor, day-detail KPI, history, team panel gated on `can_read_team`) and `frontend/src/lib/workspace.ts`. Mongolian error messages added in `frontend/src/lib/supabase/errors.ts`.
- Verification on this device: `supabase db reset --local` applied all 99 migrations and seeded cleanly; all seven SQL smokes pass under `ON_ERROR_STOP=1` including the new `supabase/tests/phase4_attendance_smoke.sql` and `supabase/tests/cross_brand_isolation_smoke.sql` (both also wired into `supabase-ci.yml`), which now asserts the five-role default for the three new permissions (`ceo`/`manager`/`employee` inactive, `super_admin` implicit, `client` denied); frontend `npm run build` (typecheck + Vite) passes; Django 63 tests pass with no migration drift; `scripts/test_rbac_authz.mjs` (14 cases), `scripts/test_rbac_matrix.py` and `frontend/scripts/mfa-assurance-smoke.mjs` pass.
- Batch-2/3/4 migrations remain local-only. No production migration was applied, nothing was deployed and `main` was not promoted.

## 2026-12-10 (UTC) — New-device recovery and Phase 1–3 verification

- Recovered the existing `integration/master-system` work on a new development machine. No functionality was rebuilt. The toolchain was re-created locally: Python 3.12.16 in `backend/.venv`, the pinned Supabase CLI 3.4.0, Docker Engine through Colima, and the frontend lockfile. `README.md` and `scripts/setup.sh` now agree on `backend/.venv`.
- The isolated Supabase stack started and `supabase db reset` applied all 95 migrations in timestamp order (including the `_45_→_47_→_46_` and `_49_→_51_→_50_` reorderings) with no error, then seeded. This is local only; Singapore was not touched.
- All five SQL smokes now execute under `psql -v ON_ERROR_STOP=1` and pass: `assert_parity_grants`, `parity_rpc_smoke`, `rls_smoke`, `auth_storage_role_smoke` and `batch3_workspace_smoke`. The two converted files initially failed with a nested-dollar-quote syntax error (inner `$$` labels closed the outer block); they now use a distinct `$do$` tag and therefore enforce their assertions. Inverting one batch-3 score expectation made the file fail as required, confirming enforcement.
- Django passed 63 tests (`apps.domain apps.accounts config`) with no migration drift. The frontend build passed (`tsc --noEmit` + Vite). The standalone RBAC check passed 14 role cases and the MFA assurance smoke passed.
- CI/test hardening: both workflows now trigger on `integration/master-system`; `supabase-ci.yml` runs `batch3_workspace_smoke.sql`; `ci.yml` gained a Django job (`manage.py test` + `makemigrations --check --dry-run`); the frontend declares Node 22 and runs type-checking as part of `build`.
- Fixed confirmed defects only: the task-drawer materials filter that dropped project-scoped files; `/people` and the admin console now gated to Supabase mode; `frontend/vercel.json` allows `geolocation=(self)` so attendance clock-in works on the deployed host; attendance shows an explicit partial-score state; `supabase/config.toml` declares Edge Function JWT settings; `registration-decide` is now a real proxy over `rpc_registration_decide`; environment examples reconciled.
- Docs corrected for label drift (`PRODUCTION_LIVE.md`, `SUPABASE_PARITY.md`, `RELEASE_READINESS.md`, `assert_parity_grants.sql`). Batch-2/3 migrations remain local-only and no production change, deployment or `main` promotion was made. Phase 4 batch-3 completion (overtime minutes, correction review, leave/WFH/trip, team KPI, KPI history, attendance policy UI, asset metadata) was not started at that point; it is recorded in the entry above.

## 2026-12-09 (UTC) — Batch 3 local Ventura integration

- Dashboard now shows personal task periods, project progress, pending approvals, a single attendance action and versioned private notes. People uses the organization and brand-scoped directory without Client rows or email disclosure. The new workflows use the existing native Supabase adapter.
- Added prospective attendance policy configuration, UTC clock events on Ulaanbaatar dates, one-shot geofence checks, optional expiry-managed location retention, correction intake and personal KPI snapshots. Approved work reports can be rated explicitly through the existing report editor. The workload and attendance scores use Ventura's verified formulas independently.
- Added internal equipment registry, timeline drag and resize, cancellation and database overlap prevention. External rentals use a separate opt-in workflow. The employee, Manager and CEO purchase sequence uses existing finance permissions and AAL2. Receipts use the private finance bucket and require verification before posting. Concurrent posting writes one ledger entry and at most one durable inventory record.
- Local Node 22 builds passed for both adapters. The isolated Supabase stack applied five additive migrations. All 26 Ventura logic fixture groups and five SQL smoke checks passed, including `supabase/tests/batch3_workspace_smoke.sql`. Synthetic browser and API checks passed four authenticated roles, note persistence and scope, equipment races, pointer moves and keyboard resize, private receipt upload, ledger retry and optional rentals, opt-in attendance, geofence and rated work reports. Ten desktop Mongolian/light and mobile English/dark captures are in the ignored `backend/.venv/batch1-browser/batch3-captures/` folder.
- Exact visual signoff awaits approved captures. Attendance correction review, overtime declarations, leave and remote-work inputs, KPI team access and history semantics remain open. Owner defaults for attendance and purchasing are in `DECISIONS.md`. The tracked launch configuration still disables hosted geolocation.
- New modules and RPCs are additive. If integration must be rolled back, revert application routing and preserve local evidence and records for an owner-approved forward migration. No production writes, reference changes or deployment.

## 2026-12-09 (UTC) — Batch 2 functional closure

- The existing Create Project form saves a private, versioned draft in Supabase or Django. It restores title, dates, roster selections and task hierarchy on reopen. The native submission commits the project, scoped employee membership, nested tasks, notifications and audit together. An identical retry returns the original project. A conflicting or invalid submission leaves the draft intact.
- Added inline project text and dates, and inline task title, description, priority and dates. Draft and saved subtasks can be reordered or nested with drag and keyboard controls. Kanban starts eligible tasks through the scoped workflow RPC and opens review for explicit submission. Both Gantt edges resize, and Calendar supports dropping onto a day, editing time/date ranges, and scheduling undated tasks. Approval remains explicit; planned projects cannot start work.
- Verified stale drafts, competing submissions, rollback, saved-tree and project-date races, and denied employee and direct table writes. The isolated Supabase stack applied 90 migrations and passed all four existing SQL smoke checks. Django passed 63 tests and migration drift check. Both frontend adapters built. Synthetic browser tests passed draft reload, keyboard and drag hierarchy edits, protected approval, Kanban start, inline persistence, pointer Gantt resize, and Calendar drop and save.
- Exact visual signoff still requires the final approved captures. The existing screens and Client exclusion remain in place. Production and Ventura were untouched.

## 2026-12-09 (UTC) — Batch 2 local core workflows

- Native signup now enrolls and verifies TOTP after email confirmation. New registration approvals require an enrolled factor. Earlier registration requests retain their previous approval contract. Existing protected-action RPC gates remain in force. A confirmed applicant stayed outside the workspace until approval and entered with the same AAL2 session afterward.
- Kept the existing project views and approval controls. Project creation defaults to the signed-in manager when eligible, reloads the selected brand roster, and keeps long forms scrollable. The existing task drawer supports assigned subtasks and inline title updates. Both adapters validate that the parent belongs to the same project. Native RLS and the insert trigger enforce this for direct writes as well.
- Local browser checks passed manager project creation with employee membership, manager approval denial, CEO approval, the same project in List, Kanban, Gantt and Calendar, subtask creation and navigation, title persistence and Escape cancellation, employee write denial, and manager cross-brand denial. A direct insert into an authorized same-brand project rejected a parent from another project. Six targeted Django tests and four native SQL smoke checks passed. The additive migration applied on the isolated stack as migration 86.
- Exact visual signoff remains blocked on the final approved captures. The earlier Master UI file is insufficient for the exact Add Project, task-editing and planning layouts. Draft autosave, atomic task-hierarchy intake in Add Project, and the full set of approved editing and scheduling interactions remain pending. No production configuration, data or deployment changed.

## 2026-12-09 (UTC) — Batch 1 final verification

- Aligned both CI workflows with Node 22, which meets the lockfile's engine requirement. Both adapters built on Node 22.23.5. The final native build passed after the auth changes. Both affected Django upload tests passed using automatically cleaned temporary media directories.
- Restarted the unlinked Supabase stack from the recorded workdir. Chrome and Playwright used loopback services, synthetic accounts and two brands. Super Admin and CEO could open both brands. Manager and Employee could open assigned work and were denied the other brand in the workspace and direct Data API. A CEO project-approval RPC rejected AAL1. A restored AAL1 session was redirected to login when MFA status could not be verified.
- Browser registration, confirmation mail and the unapproved-account gate passed. Login enrolled all four staff roles and reached AAL2. Recovery initially failed because Auth requires AAL2 to update the password of an enrolled account. The existing authenticator prompt now supports this step. Recovery, challenge cancellation, AAL1 rejection, password update and subsequent login with the same authenticator passed.
- The workspace now excludes the Client portal and rejects Client workspace sign-in. The synthetic Client account and historical brand link survived the browser test. No schema, legacy backend access rules, or production records changed.
- Rendered the cited [Master UI reference](https://www.figma.com/design/WbwkPrFZRqB6aSXv9hFPb3). It contains earlier desktop Projects list and Kanban, Calendar and brand-switcher references. The checked-in logo variants are listed in the repository map. Final approved captures and original logo provenance remain open for visual signoff. No screens were redesigned.
- **Batch 2 NO-GO** until the owner confirms the effective MFA policy for protected actions. The local checks establish the checked-in behavior. Attendance geolocation and non-project finance placement remain decisions for their respective modules.

## 2026-12-09 (UTC) — Batch 1 local baseline

- Created local `integration/master-system` at verified `origin/main` (`680b412`). Added the repository map and decision register. Ventura remained read-only. No push, deployment or production mutation.
- Installed the frontend lockfile with `npm ci` under Node 20.20.2. `npm run build` passed, including `tsc --noEmit`, for Django and Supabase builds with loopback API settings. No lint script is configured. The lockfile's Supabase packages require Node 22 or newer. Align CI with a supported Node LTS in a separately approved fix. Vite also reported mixed static and dynamic imports and a large bundle.
- Reused Python 3.15.2 in `backend/.venv`. Backend requirements installed and `pip check` passed. Django passed 60 tests on in-memory SQLite with local-memory email. The synthetic SQLite migration, demo seed, encrypted backup and restore passed integrity and digest checks. Test overrides write upload files to relative paths, so the generated files were moved under the ignored virtual environment. A later test fix can use temporary media roots that clean up automatically.
- `node scripts/test_rbac_authz.mjs` passed 14 role cases and `python -B scripts/test_rbac_matrix.py` passed. These checks mirror permissions. SQL checks are needed to establish database enforcement.
- Docker Desktop Linux engine 29.9.3 and Supabase CLI 3.4.0 ran the unlinked `backend/.venv/batch1-native` copy with API/DB ports 55421/55422, loopback auth redirects and the repository's synthetic seed. All 85 native migrations applied. `assert_parity_grants.sql`, `parity_rpc_smoke.sql`, `rls_smoke.sql` and `auth_storage_role_smoke.sql` returned the expected results via container `psql -v ON_ERROR_STOP=1`. A synthetic Auth login and its `rpc_me` Super Admin role lookup also passed through the local API.
- Stopped the Supabase test services and retained their synthetic Docker volumes. To restart from the canonical root with Docker Desktop's Linux engine and Node 20 available, run `npx --yes --package=supabase@3.4.0 -- supabase start --workdir backend/.venv/batch1-native -x studio,imgproxy,logflare,vector,supavisor,edge-runtime`. Use the isolated workdir for all local CLI commands.
- Batch 2 remains **NO-GO** pending owner confirmation of protected-workflow MFA and the historical Client transition, recovery of the approved screen and logo evidence, and authenticated same-/cross-brand browser verification. Attendance geolocation and non-project finance placement are recorded for their affected work. Current tests cover the local baseline and the single synthetic live login. They do not establish the full role and assurance matrix.

## 2026-12-03 (UTC) — Pilot readiness QA (NO-GO)

- Maintained `docs/PILOT_READINESS.md` for Dec 3 18:00 deadline.
- Local Django suite + TC-001…011 harness: PASS on SQLite; production API login FAIL (SQLite on Vercel); omega SPA WAF 403; Singapore business rows empty after wipe.
- Agent stack #28–#40 held (no merge/deploy). Candidate SPA: `https://memento.aaminkhuslen.workers.dev` (auth E2E UNTESTED).

## 2026-11-27 (Asia/Ulaanbaatar) — Singapore permanent production SoR

### Decision
Product owner: Singapore `rtlmuclxvwdmoziwnzri` is the **permanent primary production backend**. Cancel Singapore→Seoul migration. Leave Seoul untouched.

### Read-only audit
- Singapore = Django ORM schema (`domain_*`, `accounts_user`) with live rows (6 users Argon2, 5 brands, 3 projects, …).
- `auth.users` = 0; no `rpc_*`; no Storage buckets; RLS on with **no** policies (Django lock-down).
- Native frontend (`VITE_DATA_BACKEND=supabase`) **cannot** cut over yet — genuine blockers documented in `docs/SINGAPORE_PRODUCTION_AUDIT.md`.
- Brand UUIDs match Seoul native copy (reference only).

### Safe work landed (no live DDL)
- Audit + compatibility plan + encrypted backup runbook + Cloudflare Pages guide.
- Retarget `.env.example`, `frontend/.env.example`, `supabase/config.toml`, `.cursor/mcp.json` to Singapore.
- SPA `_redirects` for Pages; deployment docs updated; Seoul removed from active deploy targets.

### Blocked on Amka approval
1. Encrypted Singapore backup verification.  
2. Additive native schema apply + ETL + Auth user creation on Singapore.  
3. Then `VITE_DATA_BACKEND=supabase` + Cloudflare Pages production deploy.

---

## 2026-11-25 (Asia/Ulaanbaatar) — Preview CORS / same-origin API

### Issue
Vercel Preview (`memento-9spw4mfjd-…`) → `memento-os-api` lacked `Access-Control-Allow-Origin` because only exact CSRF defaults were allowed, and `VITE_API_BASE` bypassed the SPA `/api` rewrite.

### Fix
- Allowlist MEMENTO preview hosts in `config/origins.py` (block `memento-os.vercel.app`)
- CORS middleware before CommonMiddleware; credentialed ACAO for allowlisted origins
- Frontend prefers same-origin `/api` on MEMENTO `*.vercel.app`
- Preview env: production keeps absolute `VITE_API_BASE`; this PR Preview forces Preview API until prod API ships allowlist

### Browser verification (2026-11-25 ~14:54 Asia/Ulaanbaatar)
- SPA Preview: `https://memento-9k50x5bl5-aaminkhuslen-gmailcoms-projects.vercel.app`
- API Preview: `https://memento-os-b8kw1ejfy-aaminkhuslen-gmailcoms-projects.vercel.app`
- Real-browser: invalid login 401, valid login 200 → dashboard, session survives reload, logout 200 → login. **No CORS errors.**
- Mode: cross-origin credentialed (VITE_FORCE_API_BASE=1 → Preview API) until production API allowlist is approved.
- Remaining: SPA `/api` rewrite to `memento-os-api.vercel.app` still returns Vercel `NOT_FOUND` (same-origin path blocked until rewrite + prod allowlist).

### Security harden (same day, Bugbot / Security Agent)
- Drop claimable `memento-os-*.vercel.app` CORS match.
- Replace per-request `CSRF_TRUSTED_ORIGINS` mutation with `SpaCsrfViewMiddleware`.
- `SpaSessionAuthentication` so DRF authenticated POSTs (logout) use the same allowlist.
- **Exact-origin only:** removed team-suffix hostname patterns (hyphen-concat spoof). Preview SPA Origins must be listed in `DJANGO_CSRF_TRUSTED_ORIGINS`.
- Prefer stable SPA git alias for Preview testing.

---

## 2026-11-25 (Asia/Ulaanbaatar) — staging adapters + release readiness

### Security / stack

- #15 security re-review: **clear** (CI SUCCESS). Bugbot MFA issues resolved.
- Merge order: **#14 → #15 → #17 → #18**. Both #14 and #15 APPROVED + MERGEABLE.
- Did **not** merge or touch production.

### Adapters added (this branch)

- Approvals decide via `rpc_decide_approval` (migration 18 in repo; **not** applied to Seoul prod).
- Calendar feed + create via PostgREST/RPC.
- Reports table aggregations (workload still Django).
- Settings organization update dual-run.

### Staging environment

- **Blocked on billing approval:** Seoul `staging` branch ~$0.01344/hour.
- Preview remains Django-only; **no** Preview → Seoul prod wiring.

### Figma

- Session opened for Master file; MCP Starter **rate-limited** again (D1 remains).

### Docs

- `docs/RELEASE_READINESS.md` — tests, blockers, deploy steps.

### Next (needs Amka)

1. Approve staging branch cost (or provide staging project).  
2. Approve merge of #14 then #15 when ready.  
3. Figma upgrade/exports for UI audit.
4. Approve production API deploy of CORS allowlist so all Previews can use same-origin `/api` rewrite.

---

## Earlier same day

- #14 closed-chat RLS; #15 finance/notifications/MFA + anon RPC revoke on Seoul (through migration 17).
