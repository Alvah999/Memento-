# MEMENTOS OS | Batch 06.6 — Projects & Tasks acceptance

**Target:** `Alvah999/Memento-`, `integration/master-system`. Audited baseline `5cf31e14038d24ef3a7f97edbe5207bc36e02ea4` (Batch 07 release record). Continue from actual HEAD; do not reset or discard newer work. Finish the owner requirements, not a redesign.

## Execution contract (save tokens)

- Read this file and applicable repository rules; inspect only the relevant code and tests listed below. Do not re-audit the entire repository, read Ventura wholesale, repeat completed work, or rewrite working components.
- Work in order A → B → C → D, one focused slice per request. Reuse existing UI, RPCs, RLS, auth, MFA, storage, styling and date utilities. Ventura is read-only if needed. Prefer existing dependencies.
- Verify actual behavior; a green historical test does not prove this spec. Do not weaken permission gates, swallow errors, fake successful responses, or change assertions to accept incorrect behavior.
- Use local isolated Supabase and synthetic users only. No Singapore production connection or changes, `main` merge, deployment promotion, domain changes, credential changes, destructive reset, or force push.
- Use focused tests while editing; run the full regression only after integration or where a shared change requires it. Preserve existing unrelated tests.
- Maintain the short checkpoint at the bottom (or an equivalent existing progress document). Report only changed files, test result, remaining gap and next phase. Commit validated slices separately on the integration branch if authorized. Do not push unless asked.
- Before editing, check `git status --short`, branch, HEAD, and local database target. Stop on conflicting edits, production target, unresolved business decision or genuinely unsafe change. Otherwise proceed without asking for routine decisions.

## A — Project overlays and employee assignment

**Known evidence:** `frontend/src/pages/Projects.tsx` (list/card links ~404, 421; Kanban ~450; Gantt ~498; route detail ~546); `frontend/src/App.tsx` (`/projects/:id`); `frontend/src/components/ProjectIntakeForm.tsx`; `frontend/src/pages/Tasks.tsx`; `frontend/src/components/MyTasksPanel.tsx`; `frontend/src/lib/projectIntake.ts`; `frontend/src/lib/supabase/details.ts`.

Acceptance:
- [ ] Create, view and edit authorized projects and tasks in reusable overlay cards over the current List/Kanban/Gantt/Calendar/Dashboard. Top-right X, Escape, keyboard focus return and accessible labels. Preserve filters, selected view, URL deep links and scroll; no full page navigation or reload. Keep unsaved edits safe (autosave or discard confirmation).
- [ ] Manager creates/resumes a persisted project draft; assigns eligible employees, then individual tasks to particular project members. Each task has one accountable assignee, optional authorized collaborators, description, dates, priority, checklist and required deliverable. Show workload/assignment summary and clearly identify unassigned tasks; block invalid submission.
- [ ] Manager enters proposed MNT project expense budget before submission. **Contract revenue is not expense budget**: the baseline summary aliases contract_amount as proposed_budget. Inspect existing finance schema first; reuse a correct field or add a minimal additive migration, with existing records preserved. Limit Manager access to authorized proposal input/review, never broad financial ledger access.
- [ ] Manager submits; CEO sees employees, individual tasks, deadlines, budget and project details in the same overlay. Only CEO approves; rejection/revision and resubmission preserve the draft. Project stays pending until authorized approval.
- [ ] Approved assignments appear in employee My Tasks; draft assignments are not executable or prematurely notified. Employee opens own task, updates permitted status/checklist, comments, uploads and submits deliverable. Manager reviews/revisions; CEO project completion where existing policy requires. Preserve audit and notifications.
- [ ] Test actual browser form entry (not just direct intake RPC) with two distinct employee assignments if fixtures permit, manager submission, CEO approval, employee execution/review and reload persistence. Server denies unauthorized approval, reassignment, cross-brand access and off-scope edits. Preserve collaborator/reassignment history and existing business logic.

## B — Dates, project Kanban and Gantt

**Known evidence:** `Projects.tsx` ~101–114 (full-year sparse ticks), ~411/427 (raw dates), ~441–480 (planned → active drop calls navigate); `Tasks.tsx` ~286–347; `frontend/src/components/TimelineRangeBar.tsx`, `ResourceScheduleBoard.tsx`; `frontend/src/lib/mn.ts`.

Acceptance:
- [ ] Shared date display format YY.MM.DD (e.g. 26.12.12). Use consistently across all user-facing absolute dates including projects, tasks, details, dashboard, attendance, KPI, finance, equipment, settings, admin and notifications. Do not change ISO storage, native date-input values, time-only/duration labels or calculations. Preserve Asia/Ulaanbaatar date semantics; no timezone off-by-one. Gantt/calendar grid day labels intentionally show only day numbers.
- [ ] Project Kanban: smooth, direct drag-and-drop for every existing legal lifecycle transition. Show drag preview/drop feedback, support touch/keyboard alternative, prevent accidental click or duplicate requests. Use optimistic updates only when safe; rollback/explain rejected operations. If a transition requires approval/review/deliverables, open the existing overlay in place; never bypass authorization or navigate away. Task Kanban retains authorized transitions, employee filter and view state.
- [ ] Gantt: select year and month independently, display actual 1–28/29/30/31 day numbers only across top, readable sticky header/project labels, horizontal scrolling as needed, month/year boundaries and today's marker. Clip cross-month bars correctly. Drag body to move entire range; drag left/right edges independently to change start/finish. Snap by calendar day and show proposed dates. Role restrictions, valid range, dependencies and tasks outside project dates enforced; never silently change child schedules. Persist and refresh all affected views. Preserve keyboard resizing.
- [ ] Focused tests: mouse/pointer drag and edge resize (old regression only proves keyboard resizing), legal/denied Kanban transitions without route change, failed write rollback, reload, month switching, leap February and cross-year boundary, and exact date formatting.

## C — Calendar (both views)

**Known evidence:** `Projects.tsx` ~133–195 (project range on every day, whole-range shift), `Calendar.tsx` ~89–110 and ~204–245 (range inclusion and drop opens editor); `frontend/src/lib/supabase/modules.ts` ~612–631 (feed includes project/task ranges).

Acceptance:
- [ ] Projects appear **only** on their start and finish days, with distinguishable start/finish labels and strong existing palette colors. No project on intermediate days. Same-day projects show both milestones clearly without duplicates. Tasks show the complete inclusive date range in a lighter version of the relevant project color, with readable titles.
- [ ] Apply consistent behavior in Projects' Calendar and the standalone Calendar, including month/week/day presentations where applicable. Keep regular events/holidays independent and existing filters functional.
- [ ] Click project/task entries to open their respective overlays without losing calendar month or filter. Project milestone drag changes ONLY the selected start OR finish date; task drag shifts both dates by the same offset. Preserve time/duration for normal events. Validate boundaries and project/task constraints. Save accepted drag changes; use an in-place confirmation only when required.
- [ ] Persist and reflect changes in List, Kanban, Gantt, Calendar and the employee's tasks (including after reload); prevent stale records and rollback rejected changes. Authorized Manager scheduling only under existing permission rules.
- [ ] Test actual drag of start and finish milestones separately and multi-day task, date-cell location, no project on intervening days, full task duration, cross-month and unauthorized operations. Existing calendar-event drag test alone is insufficient.

## D — Final acceptance and regression

- [ ] Run targeted browser tests for A–C and changed SQL/RPC/RLS smoke tests, then complete build/typecheck, full Playwright and applicable database/security checks. Check local migration ledger against repository inventory (108 at audited baseline; count changes only if a migration is needed). Do not run local fixture seeds against hosted databases.
- [ ] Preserve unrelated attendance, finance, equipment, KPI, RBAC, MFA and client-exclusion behavior. Existing account/edge function tests must not be skipped silently.
- [ ] Inspect desktop and 390px mobile captures in both supported themes where practical. Check overlay close/focus, no horizontal clipping of page, readable Gantt dates, project/task color contrast, smooth drag and correct drop outcome. Keep native MEMENTOS styling; no new design.
- [ ] Update requirements traceability and progress. Report every criterion as PASS, FAIL or NOT TESTED with evidence, exact SHA and test totals. A test proves only what it asserts. Do not report whole-system GO if mandatory criteria remain open; production stays NO-GO until separately approved.

### Existing tests to extend or reuse
- `frontend/tests/e2e/batch65-assignment.spec.ts`: real lifecycle, but creates intake via RPC; add Manager form-driven test.
- `frontend/tests/e2e/business-ops.spec.ts`: around line 328 expects project navigation after Kanban drag; replace with the owner-required in-place overlay assertion. Around 377–382 verifies keyboard Gantt resize; extend to actual pointer interaction. Around 588+ tests ordinary calendar events; add project/task distinctions.
- `supabase/tests/batch65_task_assignment_smoke.sql` and `batch7_business_policies_smoke.sql`: preserve/extend relevant authorization and business rules.

### Checkpoint (update after each slice)
| Slice | State | Evidence/next action |
|---|---|---|
| A | PARTIAL | Overlay deep link `?project=`, separate `project_finances.expense_budget`, intake field required. Browser form and SQL smoke not executed (no local Docker/Supabase). |
| B | PARTIAL | `formatYyMmDd` on the listed surfaces, in-place Kanban moves, month/day Gantt with pointer and keyboard resize. Browser tests not executed. |
| C | PARTIAL | Start/finish occupancy, task spans and one-edge drags are in `frontend/tests/batch66-schedule.test.ts` (5/5). Browser calendar drag not executed. |
| D | NO-GO | `npm run typecheck` passed. Playwright, SQL ledger, and desktop/390 captures were not run. Production stays NO-GO. |

Next: run the isolated Supabase stack, apply `20261212120000_batch66_expense_budget.sql`, then `batch66_expense_budget_smoke.sql` and the Playwright suite. Baseline CI does not establish owner acceptance.
