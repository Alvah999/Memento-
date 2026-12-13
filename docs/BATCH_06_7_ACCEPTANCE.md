# Batch 06.7 — Kanban + Add Task acceptance (local)

**Branch:** `integration/master-system`  
**Scope:** Projects, Tasks, Dashboard only. No production / `main` / deploy.

## Kanban (prior)

| # | Requirement | Result |
|---|---|---|
| 1 | Shared status palette | PASS |
| 2 | Unified Projects Kanban + filters | PASS |
| 3 | Optimistic DnD + `board_order` | PASS |
| 4 | Auto Reviewing / selective Upgrading / CEO reopen | PASS |

## Add Task (this slice)

| # | Requirement | Result | Evidence |
|---|---|---|---|
| A1 | Manager/CEO/Employee create; parent project required | PASS | Overlay form; employee self-create RPC |
| A2 | Multi-employee share; employee self-assign only | PASS | Collaborator multi-select; server forbid foreign assign |
| A3 | Manager/CEO assign/edit/reassign/archive | PASS | Existing RPCs + `rpc_task_archive` |
| A4 | No employee start until project Active | PASS | Existing `rpc_task_start` project gate |
| A5 | Manager sets deadlines; CEO/Employee propose | PASS | Direct schedule vs `rpc_propose_task_deadline` |
| A6 | Overlay form: name, project, people, dates, priority, description, recurrence | PASS | `WorkspaceOverlay` create form |
| A7 | Drag Active→Reviewing without mandatory form (shared assignees) | PASS | Tasks/Projects Kanban `submitTaskReview` |
| A8 | Progress = approved/total once per task | PASS | Existing list/detail math |
| A9 | Recurrence reopen same task; dedupe; stop at project due | PASS | `rpc_process_task_recurrences` smoke |
| A10 | Overdue red flag + daily deduped notifications | PASS | UI flag + `rpc_notify_overdue_tasks` smoke |
| A11 | SQL smokes | PASS | board_order, workflow, task_create |
| A12 | Typecheck / build | PASS | frontend |
| A13 | Playwright full | NOT TESTED | Host runner flaky; Vite :5173 for owner UI |
| A14 | Production | NO-GO | Out of scope |

## GO / NO-GO

- **Local GO** for owner verification.
- **Production NO-GO**.

## Migrations (local)

- `20261213090000_batch67_project_board_order.sql`
- `20261213120000_batch67_kanban_workflow.sql`
- `20261213140000_batch67_task_create_recurrence_overdue.sql`
