# Batch 06.7 — Kanban acceptance (local)

**Branch:** `integration/master-system`  
**Scope:** Projects, Tasks, Dashboard only. No production / `main` / deploy.

## Criteria

| # | Requirement | Result | Evidence |
|---|---|---|---|
| 1 | Shared status palette Pending/Active/Reviewing/Upgrading/Finished | PASS | `frontend/src/lib/statusPalette.ts`, CSS `.st-*`, Dashboard chips |
| 2 | Unified Projects Kanban: projects+tasks, All/Projects/Tasks + employee filter | PASS | `Projects.tsx` board filters + five `LIFECYCLE_COLUMNS` |
| 3 | Project bold / task lighter accents | PASS | `lifecycleColorForKind` |
| 4 | Optimistic Kanban + `board_order` persist | PASS | `rpc_reorder_projects`, quiet reload, rollback on failure |
| 5 | All tasks Manager-approved → auto Reviewing; zero-task stays Active | PASS | `maybe_auto_project_review` + `batch67_workflow_smoke.sql` |
| 6 | Manager/CEO Upgrading with selective task return; unaffected done preserved | PASS | `rpc_project_request_revisions(..., p_task_ids)` smoke |
| 7 | CEO-only reopen Finished | PASS | `rpc_project_reopen` + employee denial in smoke |
| 8 | Task Manager Reviewing → Finished/Upgrading; no self-approval | PASS | Tasks Kanban `decideApproval` path; server `self_approval` unchanged |
| 9 | YY.MM.DD + overlay click/X | PASS | existing `formatYyMmDd` + overlays |
| 10 | Targeted SQL smokes | PASS | `batch67_board_order_smoke`, `batch67_workflow_smoke` |
| 11 | Typecheck / build | PASS | `npm run typecheck` + `npm run build` (frontend) |
| 12 | Playwright full regression | NOT TESTED this pass | Prior batch65 e2e had runner hangs on this host; Vite kept on :5173 for owner UI check |
| 13 | Production / Singapore / main merge | NO-GO | Explicitly out of scope |

## GO / NO-GO

- **Local GO** for owner UI verification on localhost.
- **Production NO-GO** until separate approval.

## Migrations (local applied)

- `20261213090000_batch67_project_board_order.sql`
- `20261213120000_batch67_kanban_workflow.sql`
