# Security scan report — Supabase SQL after `e86f837`

- **Run:** `bc-6260902d-4ddf-5041-909e-e333f25e5a34`
- **HEAD:** `fee276b56affa40d1ad8567b5ac09dec507cdc4d`
- **Scope:** `supabase/migrations/20261209*` … `20261213*` (batch2/3, phase4, workflow, ledger, trash/search, attendance, task assignment, batch7, expense budget, kanban, super-admin inheritance)
- **Method:** Read function bodies, grants, RLS/storage policies; trace attacker input → impact; check later `CREATE OR REPLACE` / revoke fixes; exclude already-reported chains unless a different complete path remains

## Validated NEW findings (3)

### 1. CRITICAL — `rpc_process_task_recurrences` callable by any authenticated user, cross-tenant

- **Location:** `supabase/migrations/20261213140000_batch67_task_create_recurrence_overdue.sql`
- **Evidence:** `:490-568` (DEFINER body with no authz; `GRANT EXECUTE … TO authenticated`); loop `:502-515` has no `organization_id` filter; mutates at `:547-558`
- **Contrast:** `rpc_expire_abandoned_receipts` correctly `REVOKE … FROM … authenticated` (`20261211110000_batch7_remaining_business_policies.sql:323`)
- **Attack path:** Any Supabase JWT → `rpc_process_task_recurrences` → reopens done recurring tasks / advances dates in **all** orgs
- **Remediation:** Cron/service_role only (revoke authenticated), or Super Admin + MFA + `current_org_id()` filter

### 2. HIGH — `rpc_notify_overdue_tasks` same pattern (cross-tenant notification injection)

- **Location:** same migration `:573-633`
- **Evidence:** DEFINER, no caller gate; selects all overdue tasks `:586-595`; inserts title-bearing notifications `:617-623`; `GRANT` to authenticated `:633`
- **Attack path:** Any authenticated caller triggers global overdue sweep; victims in other tenants get deadline notifications; response `sent` leaks global volume
- **Remediation:** Revoke authenticated; cron-only

### 3. MEDIUM — `task_dependencies` SELECT RLS skips `can_view_project`

- **Location:** `supabase/migrations/20261210130514_core_workflow_guards_and_chat_notifications.sql:78-82`
- **Evidence:** Policy = `is_internal()` + non-archived task only; writes correctly gated in `rpc_set_task_dependency`
- **Attack path:** Brand-A employee `GET /rest/v1/task_dependencies` → Brand-B task UUID edges
- **Remediation:** Require `can_view_project` on both endpoints of the edge

## Rejected candidates (why)

| Candidate | Why rejected |
| --- | --- |
| Org-wide attendance inbox/decide for any manager | Approved Batch 06 HR policy (manager review / CEO final is org-scoped by design); MFA on decide |
| `rpc_post_general_expense` / `rpc_general_expenses` for any manager | Batch 07 product policy + smoke tests; MFA; ledger SELECT still denies `project_id IS NULL` rows |
| Collaborator brand roster skipped for managers | Intentional: `rpc_project_assignment_people` includes all org managers |
| Assignee may be client if already `project_members` | Insert path blocks clients (mig 81+); collaborators exclude `role = client` |
| Parent `p_parent_id` cross-project | Blocked by `validate_subtask_parent` trigger (same-project) |
| `rpc_search` plant / org-wide leak | Replaced with `SECURITY INVOKER` + RLS (`20261210144726`) |
| `rpc_delete_attachment` org-wide | Replaced with `private.can_manage_material_trash` + MFA |
| `rpc_create_brand` managers | Now SA/CEO + MFA only |
| KPI team for managers via `kpi.team.read` | Batch 07 locks `rpc_kpi_team` to CEO/SA + MFA |
| Super Admin inheritance granting managers CEO powers | `is_ceo_equivalent` is SA+CEO only; managers unchanged |
| finance-evidence storage policies | Read/insert gated by `workspace_receipt_access` + AAL2; no public bucket |
| `rpc_decide_task_deadline` without `can_manage_brand` | Still requires `project.schedule.update` + `can_view_project` (managers’ view is brand-scoped unless collaborator elevation, which is intentional) |
| Prior known list (brand_members self-insert, materials RPCs, calendar project-less, orgs SELECT, Django eligibility 403, etc.) | Not re-reported |

## Notes

- No live Supabase PoC in this run (SQL code-trace only).
- npm/Semgrep/Gitleaks not re-run (out of SQL scope).
