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
