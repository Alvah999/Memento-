# MEMENTOS — Final Real-User QA Report

**Date:** 2026-12-13 (final completion pass)  
**Branch:** `integration/master-system`  
**Final SHA (approval):** `61f23a653974f2c84a65349e34943dc369f40cc2`  
**Environment:** Local Vite `:5173` + Supabase `mementos-baseline-win` `:54321`  
**Evidence:** `docs/qa-final-shots/` (`qa-retest-results.json`, `qa-module-smoke.json`, `qa-deep-results.json`, `retest-*`, `mod-*`, `deep-*`)  
**DB backup (local only, not committed):** `docs/qa-final-shots/mementos_pre_cleanup_20261213.dump`  
**Synthetic password:** `MementoE2E_local_2026!` (fixtures only)  
**GitHub CI:** success — https://github.com/Alvah999/Memento-/actions/runs/49089542116  
**Supabase CI:** success — https://github.com/Alvah999/Memento-/actions/runs/49089542127  
**CI fix:** `parity_rpc_smoke` → `rpc_project_request_revisions(uuid,text,uuid[])`; `phase4_attendance_smoke` SA review inheritance. Official Playwright CLI still hangs on this Windows host — standalone Chromium probes 16/16 PASS.

---

## Executive totals (this pass)

| Suite | PASS | FAIL | BLOCKED | NOT TESTED |
| --- | ---: | ---: | ---: | ---: |
| Defect retest | 13 | 0 | 0 | 0 |
| Module smoke + `/files` `/chats` | 21 | 0 | 0 | 0 |
| Deep workflows (`qa_deep_workflows.mjs`) | **16** | **0** | 0 | 0 |
| Unit (dashboardPriority / overlayIntent / workModel) | 9 | 0 | 0 | 0 |
| SQL smokes (workflow, board_order, expense_budget) | 3 | 0 | 0 | 0 |
| `tsc` + `vite build` | 2 | 0 | 0 | 0 |
| Official Playwright `webServer` suite | 0 | 0 | **1** | 0 |

**Critical/high product defects:** **0 unresolved** (DEF-001…005 fixed & retested).

---

## Defects closed

| ID | Fix | Retest |
| --- | --- | --- |
| DEF-001 | CEO Dashboard Requests include `planned` projects | PASS — approve → `in_progress` (`deep-ceo-after-approve.png`) |
| DEF-002 | Intake `freshStart` / `resetProjectDraft` | PASS |
| DEF-003 | E2E-org BLUSH + members | PASS |
| DEF-004 | `WorkPeople` keys | PASS |
| DEF-005 | Designer/Marketing/Photographer fixtures | PASS |

## MFA (local vs production)

| Mode | Behavior |
| --- | --- |
| Local DEV + loopback Supabase | Employee/manager may enter at AAL1 (`isLocalMfaLoginOptional`) |
| CEO / Super Admin | Login AAL2 still required |
| Privileged RPCs | Step-up elevator unchanged |
| Production build (`import.meta.env.DEV === false`) | Auto-optional **off**; set `VITE_LOCAL_MFA_LOGIN=required` if ever overridden |

---

## Deep workflow evidence

| ID | Status | Evidence |
| --- | --- | --- |
| DEEP-create planned + budget | PASS | `deep-composer.png` + SQL |
| DEEP-approve CEO → in_progress | PASS | `deep-ceo-after-approve.png` |
| S05-kanban-dnd | PASS | `deep-kanban-dnd.png` |
| S07-gantt-resize | PASS | `deep-gantt.png` (handle / bar) |
| S07-calendar | PASS | `deep-calendar.png` |
| S04-add-task persist | PASS | SQL + `deep-add-task.png` |
| S12-chat-send | PASS | `deep-chats.png` |
| S08 attendance shell | PASS | mount (`leaveTravelHints=false` — deep leave/travel forms not separate) |
| S09 finance shell | PASS | `deep-finance.png` |
| S10/S11 equipment/KPI shells | PASS | shots |
| S12 files | PASS | `deep-files.png` |
| S16 draft concurrency RPC | PASS | `rpc_save_project_draft` present |
| S03 employee deny approve | PASS | `deep-emp-neg.png` |
| S14 SA overview MFA | PASS | `deep-sa-overview.png` |
| VIS 390 dark MN | PASS | `deep-projects-390-dark-mn.png` |

---

## Cleanup performed

- Local DB dump taken before cleanup.
- Removed verified synthetic QA projects/tasks/notifications (`Winter Marketing Campaign QA*`, `Deep QA Campaign*`) and manager intake drafts.
- Removed temporary `_patch*`, `_debug*`, probe log dumps, and local MFA secret files (never committed).
- Preserved e2e seed fixtures, real org brands outside e2e cleanup scope, schema, and role accounts.

---

## Security assessment

- Production auth: login MFA optional path is DEV/loopback-gated; CEO/SA + privileged step-up preserved.
- Employee cannot approve projects (negative PASS).
- Client workspace exclusion unchanged (prior PASS).
- No credentials / `.env` / MFA secrets in git.
- Official domains unchanged: `https://mementos-app.vercel.app/` · `https://mementosadmin.vercel.app/`

---

## Release gates

| Gate | Status |
| --- | --- |
| Local functional GO | **GO** (synthetic e2e org) |
| Official Playwright suite | **BLOCKED** (runner hang; standalone Chromium probes used) |
| Push `integration/master-system` | Pending this commit |
| Vercel preview smoke | After push |
| Merge `main` / production promote | **Requires owner approval naming commit SHA** |
| Production GO | **NO-GO** until owner-approved promote + live verify |

---

## How to reproduce

```text
Get-Content tests/e2e/seed.sql -Raw | docker exec -i supabase_db_mementos-baseline-win psql -U postgres -d postgres
node scripts/qa_defect_retest.mjs
node scripts/qa_module_smoke.mjs
node scripts/qa_deep_workflows.mjs
cd frontend && npx tsc --noEmit && npm run build
```
