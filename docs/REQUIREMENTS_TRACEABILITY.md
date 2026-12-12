# Requirements Traceability & Discrepancies

Authority: Final PRD v1.0, SRS, ERD, API spec, approved navigation (this brief), Figma Master UI.  
Workload v1.1 remains proposed until scope confirmation.

## Discrepancies (need clarification / assets)

| ID | Topic | Current repo | New mandate | Decision |
|----|--------|--------------|-------------|----------|
| D1 | Figma access | Prior Calendar frames available; Master MCP rate-limited (Starter) | Pixel-accurate Welcome/Auth/Kanban/Gantt | **Blocked** — need exports or MCP upgrade; not inventing UI |
| D2 | Primary nav | Tasks + Calendar in WORKSPACE; People under Management | No Tasks/Calendar/People/Brands/Approvals/Workload/Notifications as primary items | **Implementing** sidebar per mandate; routes retained |
| D3 | Auth marketing copy | Login hero has slogans + demo grid | Welcome: logo + artwork + Enter only; no slogans | Deferred until Figma assets |
| D4 | Tailwind | Custom `styles.css` only | Tailwind required in stack | Add Tailwind incrementally; do not rebuild working screens blindly |
| D5 | TanStack Query | Not installed | Allowed where appropriate | Add when cutting modules to Supabase fetches |
| D6 | Projects views | List/detail only | Table + Kanban + Gantt inside Projects | Pending Figma + implementation |
| D7 | CRM scope | Existing CRM pages | Preserve until docs clarified | No expansion |
| D8 | Django API | Local/admin fallback | Prefer Supabase-only unless documented need | **Decided** — Supabase is the only live target (`VITE_DATA_BACKEND=supabase`); Django remains a local/admin fallback |

## Contextual access (proposed for removed sidebar items)

| Feature | Proposed access | Status |
|---------|-----------------|--------|
| Tasks | Project detail; Dashboard “Open tasks”; global search; `/tasks` deep link | Routes kept |
| Calendar / Workload | Dashboard deadlines; Reports; `/calendar` deep link; Project Gantt later | Needs confirmation |
| Approvals | Dashboard “Pending approvals”; topbar badge → `/approvals` | Topbar link added |
| People | Settings → Users; `/people` deep link | Needs confirmation |
| Brands | Global brand switcher; Settings brand admin; `/brands/:id` | Switcher remains |
| Notifications | Topbar bell → `/notifications` | Topbar link added |
| Workload matrix | Calendar Workload tab; People; Reports export (v1.1) | Keep until nav confirmed |

## Module → implementation map

| Module | Django | Singapore SQL (native) | Frontend | RLS |
|--------|--------|-----------|----------|-----|
| Auth | Session+CSRF | Auth + memberships | Dual-run | Helpers + MFA gate |
| Brands | REST | `brands` + RPC contacts | UUID switcher | `can_manage_brand` |
| Projects/Tasks | REST | Tables + patch triggers | Pages | `can_view_project` |
| Finance | REST | `rpc_post_ledger` | Page | Manager + overpay |
| Chats | REST | `messages` Realtime-ready | Page | Project-scoped |
| Materials | REST+files | Storage ACL | Page | `can_read/write_attachment` |
| Portal | REST | Shares + feedback | Portal shell | Client isolation |

## Phase 4 closure (2026-12-10)

Local migrations and tests only; none of these migrations has been applied to Singapore.

| Requirement | Migration | Evidence |
|-------------|-----------|----------|
| Overtime declaration and minute calculation | `20261210090000_phase4_attendance_actions_and_requests.sql`, `20261210092000_phase4_kpi_overtime_team_history.sql` | `phase4_attendance_smoke.sql` overtime day math (90 min) |
| Attendance correction intake, review, cancel | `20261210091000_phase4_attendance_correction_review.sql` | correction replay/`edit_conflict`/cancel assertions |
| Leave / WFH / business-trip requests and approval | `20261210090000_phase4_attendance_actions_and_requests.sql` | request lifecycle, self-decision denial, approved-request gate |
| Team KPI access and month history | `20261210092000_phase4_kpi_overtime_team_history.sql` | team KPI manager access, employee denial, history range |
| Attendance policy configuration | `20261210090000_phase4_attendance_actions_and_requests.sql` | publish/backdate/role denial, no seeded policy |
| Equipment asset metadata | `20261210093000_phase4_equipment_asset_metadata.sql` | 9-argument save, version conflict, cleared fields |
| Five-role defaults for new permissions | `20261210090000_phase4_attendance_actions_and_requests.sql` | ceo/manager/employee inactive, super_admin implicit, client denied |

## Windows Batch 1 baseline

Baseline source `65495cb7c710977fbbe1eb524829ce8c72b48bb4`. Scope is the Windows checkout, fresh synthetic Supabase stack and existing automated suite. The evidence below does not grant production or visual signoff.

| Area | Recovered evidence |
| --- | --- |
| Staff role coverage | One Playwright case each for Super Admin, CEO, Manager and Employee. Real login and TOTP, eleven staff routes, Super Admin console access and CEO denial, seeded Employee work and Manager attendance-review denial. |
| Client exclusion | One Playwright case checks explicit staff-only rejection, no stored session or MFA prompt, and no shell project fetch. `Login.tsx` surfaces the rejection and `auth.ts` withholds the Client identity before shell hydration. The historical backend records sit outside this batch. |
| Business operations | Five Playwright cases in `business-ops.spec.ts` cover Manager expense reload persistence, Manager project creation and CEO approval, Manager task assignment and Employee start/submission, Manager equipment booking and cancellation, and Employee purchase through receipt upload, verification and ledger posting. |
| SQL and authorization | Seven executed files cover parity grants (`assert_parity_grants`), RPC invariants (`parity_rpc_smoke`), RLS grants (`rls_smoke`), Auth/Storage roles (`auth_storage_role_smoke`), workspace formulas and workflows (`batch3_workspace_smoke`), attendance requests, corrections, team KPI/history and equipment metadata (`phase4_attendance_smoke`), and brand-scoped workspace reads and denials across six synthetic actors (`cross_brand_isolation_smoke`). |
| Auth cleanup and errors | `auth.ts` attempts the legacy Django logout only when a legacy cookie is visible, with one attempt per tab when session storage is available. `errors.ts` replaces matching infrastructure diagnostics and `services.ts` supplies safe fallback GoTrue sign-in messages. Browser network observations cover normal native login and Client rejection. Legacy-cookie-present cleanup and forced unknown-error branches have no dedicated case in this suite. |
| Intentionally inactive | Client workspace and “Ажлын чиглэл” are excluded. Attendance policy is unseeded. Attendance review, request approval and team KPI grants default off for CEO, Manager and Employee. External rentals and optional purchasing configuration require explicit owner policy. |
| Incomplete coverage | Staff route smoke checks establish navigation only where no mutation assertion exists. Dashboard notes, draft and hierarchy editing, Kanban/Gantt/Calendar persistence, chat, Materials, People, notifications, settings, reports and admin mutations lack dedicated cases in these ten specs. Existing historical evidence remains in `PROGRESS.md`. |
| Unverified | Final approved Living Door and asset fidelity, theme/locale/mobile visual signoff, registration and recovery, and production deployment/migration status were outside the executed browser cases. The local release candidate does not establish those gates. |

## Batch 2 core workflows

| Workflow | Source and regression coverage |
| --- | --- |
| Project intake and lifecycle | `ProjectIntakeForm.tsx` uses the existing versioned draft and atomic intake. `Projects.tsx` uses the same persisted project IDs in List, Kanban and Gantt. The first Batch 2 migration adds staff-scoped review feedback. Intake remains pending until explicitly approved. The second migration wraps completion and delivery attachment linking in one transaction. |
| Task hierarchy and review | The existing task drawer and Approvals page handle assignment, editing, submission, review and revision. The additive migrations add scoped prerequisite links, cycle checks across hierarchy and dependencies, rejection of blocked transitions, unfinished-child checks at approval and completion, and assignee access to the reviewer's recorded reason. |
| Calendar | Native views and editors use the project and task rows already read for the feed, including subtasks. The recurring-create wrapper uses the existing event and recurrence RPCs in one transaction. |
| Project chat and Materials | Project and notification links select the authorized conversation. Native message notifications target active staff project members. Read cursors use the last loaded message and advance monotonically. Existing Materials Storage and signed downloads remain the source for attachments and previews. |
| Execution | `business-ops.spec.ts` extends the project and task cases and adds two cases for Calendar and chat/Materials. Exact outcomes and limits are recorded in `PROGRESS.md`. |

## Batch 3 operational workflows

Ventura's `index.html` attendance actions, geofence and logged session rules and `js/ventura-logic.js` KPI and rental fixtures provide the functional comparison. `tests/logic-audit.js` exercises the reference directly. MEMENTOS retains its own screens, roles, ledger, time zone, and private Storage paths.

| Workflow | Acceptance evidence |
| --- | --- |
| Finance | The Finance list and project detail read the same reversal-aware Postgres balances. The browser posts income and expense, submits the expense form twice, checks there is one persisted row, reloads the totals and switches the CEO's brand filter. The SQL smoke checks overpay, conflicting replay, MFA, a reversal, and out-of-scope projects. |
| Purchasing | The browser uses Employee, Manager and CEO sessions for request, forward, approve, recording, private upload, verification, posting, replay and signed read. An Employee can read their request status with its receipt path withheld. Finance evidence has no Materials row. The SQL smoke checks return, denied recording of a returned request, duplicate forwarding, the synthetic approval ceiling, rejected missing-receipt or unverified posting, and one ledger entry and one durable asset after repeated posting. |
| Equipment | The browser creates and edits metadata, reloads it, reserves an asset, drags and resizes the reservation and cancels it. The SQL smoke verifies collision rejection, a successful overlapping resize of the same booking, stale-version rejection and reuse after cancellation. |
| People | The People page checks scoped Employee visibility and Client exclusion. The SQL smoke verifies Super Admin suspension and reactivation of a synthetic Employee, denied Manager self-assignment and authorized multi-brand Manager assignment with scoped directory reads. |
| Attendance | A dedicated synthetic organization covers geofenced clock-in/out, denied location, break state at session boundaries, overtime and reload. The SQL smoke also covers location accuracy, absent raw-coordinate retention, corrections, approved leave and WFH, business trips and request decisions. |
| KPI | The existing Ventura formula assertions cover work and attendance scores. A closed-month SQL scenario has Team KPI read first, changes the underlying attendance fixture and then checks personal detail, history and unchanged frozen scores. The browser verifies personal detail and updated history, and stays outside Team KPI without a grant. Older snapshots retain their scores and have daily detail only if it was stored. |

Organization policy, role activation, financial thresholds, rental terms, record retention and final production approval remain owner decisions in `DECISIONS.md`.

## Batch 4 system-wide closure

The current approved sidebar has Home, Work, Ops, Team and Settings. Calendar and authorized Finance are available directly, alongside their existing contextual entry points. Super Admin keeps its separate console and entry guard. The Client workspace is excluded. The active routes, search, code and database migration inventory contain no Work Direction catalog or route.

| Workflow | Implementation and acceptance coverage |
| --- | --- |
| Search and navigation | Debounced literal brand, project and task name search uses caller RLS. The workspace test checks grouped links, destination routes, denied items, empty search, and task deep linking. |
| Brands and preferences | Existing switcher persists an authorized brand ID per account and preferences persist on the device. Brand creation verifies staff scope and session MFA in the RPC. Configuration uses an audited organization update and retains personal controls if the organization cannot be read. |
| Notifications | Recipient-scoped routes persist one-read and read-all acknowledgements. The shell refreshes the unread badge on acknowledgement, navigation, focus and periodic polling. |
| Trash | Materials files and links are the approved restore scope. The existing archive flag still gates metadata and Storage. New Trash rows can be restored; historical archive rows keep their original state. Linked evidence, messages, shared files and files with missing Storage objects are protected. Attachments have no permanent delete action in the workspace or Super Admin console. |
| Audit, registration and accounts | Existing board manages registrations and roles. Member role changes and Manager brand assignments save together. The workspace audit history uses the existing organization and Super Admin boundaries, including MFA. The existing Super Admin record is protected from the new account actions. |
| Password and session management | Settings verifies the current password in an isolated Auth client so the workspace keeps its AAL2 session. Password reset email requires an authorized Super Admin or the existing self-service flow. Session revocation uses the authorized target's Auth sessions and records an audit entry. |

## Batch 05 owner policy reconciliation

Documentation-only batch; no schema, RPC, RLS, frontend or test change. The owner approved 21
policies on 2026-12-11. The full matrix, conflict register, dependencies and unresolved edge cases
are in [BATCH05_POLICY_RECONCILIATION.md](BATCH05_POLICY_RECONCILIATION.md).

| Policy area | Approved rule | Current state | Conflict / acceptance path |
| --- | --- | --- | --- |
| Attendance cohort | Employee, Manager, CEO | Configurable `tracked_users`; unseeded | Publish approved cohort; assert Client/untracked denial |
| Schedule | Mon–Fri 10:00–19:00, break 13:00–14:00, Asia/Ulaanbaatar | Configurable; fixtures use 09:00–18:00 synthetic values | Publish approved shift; add 10:00/13:00 late/break math |
| Holidays | Mongolian public + company | `holidays date[]`, used by `kpi_attendance_days`; no calendar | Maintain calendar and test multi-year absence math |
| Overtime | Manager-approved | Self-declared `overtime_start` | **Conflict**: add approval record and gate KPI |
| Geolocation | Office check-in/out, Ventura geofence | Haversine geofence on clock in/out | Config ready; numeric parameters open |
| Raw coordinates | Discard after verification | Stored only when `retention_days` is set; purge + pg_cron | Leave retention null; G3 applies if set |
| Location failure | Allow and flag for review | **Conflict**: raises `attendance_location_required` / `attendance_outside` | Record event with review flag; reviewer resolution |
| Attendance corrections | CEO only | **Conflict**: `attendance.review` permission, default false | Bind to CEO role; Manager denial |
| Leave/WFH/trips | Manager review, CEO final | **Conflict**: one `decided_by`, one status stage | Add two-stage decision with audit; self-approval guard |
| KPI formulas | Ventura | Implemented and formula-tested | Re-run under approved policy |
| Team KPI | CEO + Super Admin only | **Conflict**: permission-shaped `kpi.team.read` | Restrict to CEO/SA; Manager denied even if granted elsewhere |
| Historical KPI | Frozen with audited corrections | Frozen insert-once with `day_detail`; no adjustment path | Add audited correction record |
| Purchase approval | CEO directly; no Manager forwarding | **Conflict**: `submitted → forwarded → approved` | CEO approves `submitted`; retire forward requirement |
| Receipt verification | Managers verify own uploads | Implemented; no self-block | Add explicit assertion and verifier audit |
| External rentals | Disabled | Default `false`; RPC behind flag | Assert surfaces/RPC unavailable while disabled |
| Durable vs consumable | Durable → Equipment, consumable → expense | Configurable classifications; post action implements both | Seed classifications; re-post idempotency |
| Abandoned receipts | Seven-day retention | **Gap**: no expiry | Audited, idempotent cleanup job |
| Finance | General expenses inside Finance | **Conflict**: ledger and `Finance.tsx` project-only | Add general-expense surface with same auth/audit |
| Evidence archive | CEO/SA read; narrow Manager upload/verify | **Conflict**: Manager read via finance scope | Narrow reads; retain scoped upload/finalize |
| MFA | Signup enrollment, reuse, protected-action assurance | Implemented and tested | Preserve |
| UI | Current MEMENTOS design | Implemented | Visual signoff remains gate D1 |

Batches 2–4 behaviour listed above is unaffected and must remain green. Implementation of these
conflicts belongs to a later batch; this section only records the delta.

## Batch 06 attendance policy implementation

Implemented 2026-12-11 in
`supabase/migrations/20261211090000_batch6_attendance_policy.sql`. Additive only: existing
events, requests and policies are preserved, new columns are nullable or defaulted, historical
events report `review_status = 'none'`, and the policy governs events and requests created after
publication. Ventura and the SPA layout are untouched.

| # | Approved policy | State | Acceptance evidence |
| --- | --- | --- | --- |
| 1 | Employees, Managers and CEOs register attendance | Met | `rpc_publish_attendance_policy` rejects tracked users outside Employee/Manager/CEO; `rpc_attendance_clock` still denies untracked actors and Clients with `attendance_inactive`; SQL smoke asserts both |
| 2 | Mon–Fri 10:00–19:00, break 13:00–14:00, Asia/Ulaanbaatar | Met | `rpc_attendance_workspace` returns `work_start 10:00:00`, `work_end 19:00:00`, `break_windows [{13:00,14:00}]`, `weekends [0,6]`; SQL smoke asserts a 10:07 clock-in is late against the approved start |
| 3 | Mongolian public holidays and configurable company holidays | Met (fixed statutory dates) | `mongolian_public_holidays(year)` returns the fixed dates; `workspace_is_holiday(org, day)` also reads `public.holidays`; both drive break/late/holiday math and KPI non-working days. Lunar festival dates remain owner-supplied |
| 4 | Manager-approved overtime, self-approval prohibited | Met | `overtime` request kind with Manager review; `rpc_attendance_request_decide` refuses the requester with `invalid_state` before role checks; KPI awards overtime minutes only inside an approved interval |
| 5 | Reuse Ventura's verified office geofence | Met | Same haversine and `max_accuracy_m` logic as `20261210142625`; location requested only for `clock_in`/`clock_out`; break, WFH and business-trip actions never geofenced |
| 6 | Request location only at office check-in/out; discard raw coordinates | Met | The clock RPC computes the check in memory and writes only `location_status`/`location_failure`; no `attendance_locations` insert exists, so no coordinate is retained |
| 7 | Failed or denied verification allows attendance and flags for CEO review | Met | Unavailable, accuracy and out-of-radius fixes record the event with `review_status = 'pending'` and return success; E2E clocks in/out with denied permission and an out-of-radius fix and sees the flagged notice/badge |
| 8 | Attendance correction approval is CEO-only | Met | `rpc_attendance_correction_inbox` and `rpc_attendance_correction_decide` bind to `current_role() = 'ceo'`; Manager gets 403; CEO self-decision refused |
| 9 | Leave, WFH and business trips: Manager review then CEO final approval | Met | New `manager_approved` stage with recorded Manager decision; stage 1 is Manager-only, stage 2 CEO-only; CEO cannot skip stage 1; Manager and requester self-review refused |

**Unresolved escalation cases stay pending.** A CEO's own leave/WFH/trip or correction, a
Manager's own request, and any stage with no eligible role holder never transition: the row stays
`pending`/`manager_approved` as applicable, is absent from queues the caller cannot review, and no
other role can force it. Cross-brand denial, personal-only KPI for employees and the inactive
Finance surface remain asserted in the same E2E case. Team KPI role binding (Batch 05 row 11) and
the non-attendance conflicts remain for a later batch.

## Batch 06.5 employee-specific task assignment

Implemented 2026-12-11 in
`supabase/migrations/20261211100000_batch65_task_assignment.sql`. Additive only: `tasks` gains a
defaulted `requires_deliverable` column, `task_assignment_events` is new, and every replaced RPC
keeps its previous behaviour while accepting the assignment superset. Existing project, task,
comment and notification rows are preserved. The MEMENTOS design, sidebar and Ventura are
unchanged.

| Requirement | State | Acceptance evidence |
| --- | --- | --- |
| Manager selects employees when creating a project | Met | Intake form employee search (`Ажилтан хайх`) lists project candidates with name, job title and current workload; selected members are submitted as `member_ids`; SQL smoke and E2E verify `project_members` |
| Individual tasks assigned to specific project members | Met | Each intake task row carries `assignee_id`; `rpc_submit_project_intake` and `rpc_create_task_in_hierarchy` reject an assignee who is not a project member; E2E verifies two tasks for the employee |
| Multiple tasks per employee, collaborators, one primary assignee | Met | `primary_assignee_id` is authored per task; `rpc_task_set_contributors` stores project-member collaborators; E2E seeds a manager collaborator on the employee's task |
| Searchable selection with names, avatars and workload | Met | Search matches first/last name and title; the candidate list shows avatar and open/overdue workload from the same task rows |
| Per-task deadline, priority, description, checklist, deliverables | Met | Intake rows and `rpc_create_task_in_hierarchy` support `due_date`, `priority`, `description`, `start_date`, `estimated_hours`, checklist items and `requires_deliverable`; E2E verifies the checklist item and the persisted flag |
| Employee reassignment and audited assignment history | Met | `rpc_task_reassign` (manager-authorized) writes `task_assignment_events`; a trigger records manager table updates too; the drawer renders "Оноолтын түүх"; E2E sees `assigned` and `activated` rows |
| Unassigned tasks displayed separately | Met | Intake shows "Оноогдоогүй ажил" and the summary counts `unassigned`; the Tasks list groups a "—" assignee group |
| Assignment/workload summary before CEO submission | Met | `rpc_project_assignment_summary` returns per-person task counts, workload percentage, totals and proposed budget; E2E asserts budget 5000, 2 people, 2 assigned, 0 unassigned |
| Employees notified when the approved project activates or assignments change | Met | Draft assignments emit no notification; `rpc_project_approve` emits `project-active` and `activated` history idempotently; reassignment notifies the new assignee; E2E asserts silence before approval and one notice after |
| My Tasks on Dashboard and Projects & Tasks | Met | `MyTasksPanel` renders on both; E2E opens a task from the Dashboard in place |
| Grouped Today / Upcoming / Overdue / In Progress / Under Review / Completed | Met | `groupMyTasks` assigns exactly one bucket per task with documented precedence; remaining-time labels are shared |
| Task overlay without leaving the page | Met | Rows open the existing `TaskDrawer`; the E2E employee starts, checks, comments and submits from the Dashboard overlay |
| Update authorized statuses, checklists, deliverables, comments, submit for review | Met | Drawer actions call the existing guarded RPCs; E2E verifies `in_progress` → checklist → comment → `in_review` and the persisted comment |
| Show deadlines, project context and remaining time | Met | List, panel and drawer render due date, project/brand and `remainingLabel` |
| Prevent unauthorized assignment, budget, deadline or task edits | Met | Assignment controls render only for `can_assign_tasks`; `rpc_task_reassign` returns 403 for employees (E2E); budget/deadline stay manager/CEO-gated |
| Manager groups tasks by employee | Met | Tasks list renders one group per assignee with a count |
| List/Kanban/Gantt/Calendar filter by employee | Met | Shared `assignee` parameter filters all four views; Calendar scopes events and tasks by the selected person |
| Completed, outstanding, overdue totals and workload | Met | Per-person workload card and summary RPC expose open/done/overdue/hours and workload percentage |
| Submission and revision history preserved | Met | Existing comments, revision reason and `task_assignment_events` remain readable in the drawer |
| Manager requests revisions and reviews submissions | Met | Existing approval surface and `rpc_task_submit_review` unchanged; E2E manager approves the submitted task |
| CEO overlay shows details, assignments, tasks, deadlines, proposed budget | Met | The approval overlay renders `rpc_project_assignment_summary`; E2E asserts budget, employee, both task titles and assignment counts |
| CEO-only project approval preserved | Met | `rpc_project_approve`/`rpc_decide_approval` keep the CEO binding; no new approver role added |
| Membership enforced at DB/RPC; draft not activated; synchronized; cross-brand denied | Met | RLS `can_view_project` on history, member checks in collaborators/reassign/intake, no draft notifications, shared queries feed every view, E2E cross-brand read denied |

**Remaining edge cases.** Assignment changes made after activation notify the new assignee but do
not retroactively notify a removed collaborator beyond the history row. Workload percentage uses
each person's open task count and estimated hours from the loaded project scope, not a
cross-project capacity model. Client users remain outside the workspace and cannot receive task
assignments.

## Batch 07 remaining business policies

Implemented 2026-12-11 in
`supabase/migrations/20261211110000_batch7_remaining_business_policies.sql`, plus the existing
SPA surfaces. Additive only: `ledger_entries.project_id` becomes nullable behind a scope check,
`purchase_requests` gains `receipt_expires_at`/`receipt_expired_at`, `kpi_snapshot_corrections` is
new, and the replaced RPCs keep their signatures. Existing rows, history and the Ventura reference
are untouched.

| # | Approved requirement | State | Acceptance evidence |
| --- | --- | --- | --- |
| 1 | General expenses | Met | `rpc_post_general_expense`/`rpc_general_expenses` store and list org-wide expenses with AAL2, Manager+ roles, idempotent replay and an audit row; `Finance.tsx` adds the "Ерөнхий зардал" form and recent-list panel |
| 2 | CEO-only purchase approval | Met | `rpc_purchase_transition` lets the CEO decide `submitted`; `can_forward` is false and forwarding raises `insufficient_privilege`; the business-ops E2E submits as Employee, sees no Manager forward control and approves as CEO |
| 3 | Financial privacy | Met | `workspace_receipt_access` grants reads to CEO/SA at AAL2 and the recording Manager only; `rpc_purchase_workspace` withholds `receipt_path` from other readers and `Equipment.tsx` gates the open button on `can_view_receipt` |
| 4 | Manager receipt verification | Met | The recording Manager keeps upload (`can_upload`) and verify (`can_verify`) inside `workspace_finance_scope`; verify requires the stored evidence and bumps the version |
| 5 | Seven-day unsubmitted receipt expiration | Met | Recording sets `receipt_expires_at`; `rpc_expire_abandoned_receipts` deletes the evidence, returns the request to `approved`, stamps `receipt_expired_at` and audits `purchase.receipt_expired`; pg_cron schedules it hourly when available; the smoke runs it twice to prove idempotency |
| 6 | Durable asset registration | Met | Posting a durable classification still inserts one `equipment_assets` row and one ledger expense; the Equipment record form keeps the metadata fields and classification select |
| 7 | Duplicate prevention | Met | `guard_equipment_asset_duplicates` rejects a duplicate non-archived serial or registration number prospectively; the smoke asserts the second insert fails |
| 8 | Consumables as expenses | Met | A consumable classification posts the ledger expense and no asset row; the smoke asserts both shapes |
| 9 | External rentals disabled | Met | `rpc_record_external_rental` always raises `external_rentals_disabled`, `rpc_configure_purchasing` rejects `p_external = true`, and `rpc_purchase_workspace` returns `external_enabled = false` and no rentals |
| 10 | Verified Ventura KPI formulas | Met | The formula functions are unchanged; team/personal/history reads only change who may read them |
| 11 | Employee-only personal visibility | Met | `rpc_kpi_workspace` returns the caller's own snapshot only; employees cannot read `rpc_kpi_team` |
| 12 | Authorized CEO/Super Admin access | Met | `rpc_kpi_team` and `can_read_team` are role-bound to CEO/Super Admin regardless of `kpi.team.read`; the attendance smoke proves Manager `forbidden` |
| 13 | Frozen historical results | Met | `kpi_monthly_snapshots` rows are never updated; corrections live in the append-only `kpi_snapshot_corrections` table |
| 14 | Audited corrections | Met | `rpc_kpi_correct` (CEO/SA + AAL2) records actor, reason, previous and new values and an audit row; `rpc_kpi_history` applies the latest correction; `rpc_kpi_corrections` lists them |
| 15 | Role boundaries | Met | Batch 06 attendance role binding plus Batch 07 KPI, finance and purchasing role binding; the SQL smokes assert Manager/Employee denials |
| 16 | Mandatory signup MFA and verified session reuse | Met (unchanged) | Existing signup enrollment gate, `signInWithMfa` and `mfa-assurance-smoke.mjs`; the repaired local edge runtime lets the admin recovery E2E complete with the same authenticator |
| 17 | Protected-action security | Met (unchanged) | `require_privileged_mfa` still runs before every new RPC; the E2E proves AAL2 recovery and session revocation |
| 18 | Reproducible Super Admin password-reset test environment | Met | `supabase/functions/.env.example` documents the local `APP_URL`; with `APP_URL=http://127.0.0.1:5173` the admin recovery E2E passes on the local stack |

**Preserved Batch 06.5 behaviour.** Overlays, date formatting, Kanban, Gantt, Calendar
drag-and-drop and individual task assignment are unchanged by Batch 07; the full local Playwright
suite covers them again after integration.

## Batch 06.6 projects and tasks

| Requirement | State | Evidence |
| --- | --- | --- |
| In-place project and task overlays | Implemented, browser NOT TESTED | `WorkspaceOverlay`, `?project=` on Projects, dashboard and calendar. `/projects/:id` remains. |
| Expense budget separate from contract revenue | Implemented, SQL NOT TESTED | `20261212120000_batch66_expense_budget.sql` adds `expense_budget` and points `proposed_budget` at it. |
| YY.MM.DD display | Implemented, browser NOT TESTED | `formatYyMmDd` / `formatYyMmDdTime`. Date inputs stay ISO. Unit test covers `26.12.12` and the Ulaanbaatar shift. |
| Project Kanban legal moves | Implemented, browser NOT TESTED | Drop opens the overlay and does not call the lifecycle RPC. |
| Month-day Gantt | Implemented, browser NOT TESTED | Year and month selects, day numbers, body and edge drag via `TimelineRangeBar`. |
| Calendar start/finish and task spans | Logic PASS, browser NOT TESTED | `frontend/tests/batch66-schedule.test.ts` 5/5. Playwright calendar spec added and not run. |
| Full regression and visual signoff | NOT TESTED | No local database in this environment. Production remains NO-GO. |
