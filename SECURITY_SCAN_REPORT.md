# MEMENTO OS — Vulnerability Scan Report

**Repository:** Memento-  
**Scanned commit:** `fee276b56affa40d1ad8567b5ac09dec507cdc4d` (`Release the theme switching fix`)  
**Run:** `bc-4088d49b-d2f4-4665-a5c0-13b72f2b37e4`  
**Scan time (PST):** 2026-12-14T01:33:29-08:00  
**Mode:** Read-only audit originally. Remediation landed in
`supabase/migrations/20261214120000_security_scan_vuln_remediation.sql` and
Django `_require_calendar_event_mutate` (VULN-001–004).

## 1. Executive summary

This run reviewed the Django API, native Supabase migrations added after the last scan (`e86f837`), Edge Functions, frontend auth surfaces, and dependency advisories.

**New confirmed findings: 4 total — 1 critical, 1 high, 2 medium.**

The highest-impact issues are two Batch 06.7 maintenance RPCs (`rpc_process_task_recurrences`, `rpc_notify_overdue_tasks`). Both are `SECURITY DEFINER`, have no caller/org/MFA gate, and are `GRANT`ed to `authenticated`. Any Supabase JWT can mutate or notify across **all tenants**. That is the opposite of the Batch 07 pattern used by `rpc_expire_abandoned_receipts`, which correctly revokes `authenticated`.

Django ProjectListView’s 403-without-rollback bug and BrandDetail sibling leak are **fixed in code** on this commit. Previously reported open items (login lockout, unthrottled register, unscoped materials, attachment brand mismatch, org settings GET, materials HTTPS phishing, `brand_members` self-insert, and others) were re-checked and **not re-reported**.

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Frontend (`frontend/src`) | Auth pages, Materials/Portal links, MFA QR `dangerouslySetInnerHTML`, adapter switch, Vercel headers |
| Django API (`backend/apps/domain/api.py`, `access.py`, accounts, CORS/CSRF) | All listed routes, including intake, chats, written reports, backup, client portal |
| Supabase SQL | Migrations `20261209*`–`20261213*` (batch2/3, phase4, workflow, attendance, task assignment, batch7, expense budget, kanban, super-admin inheritance) plus later replaces of older RPCs |
| Edge Functions | `admin-notify`, `admin-user-ops`, `mfa-admin-delete-factor`, `registration-decide` |
| Dependencies | `npm audit` in `frontend/` |
| Production notes | `docs/PRODUCTION_LIVE.md` (2026-12-10: schema through `_85_`; later batches may not yet be applied) |

## 3. Tools executed and results

| Tool | Result |
| --- | --- |
| Manual code-trace (SQL + Django call chains) | Primary method. Confirmed grants, DEFINER bodies, RLS predicates, Django views |
| Django APIClient PoC (isolated SQLite test DB) | `POC_OK` log at `/opt/cursor/artifacts/django_security_poc.log` |
| `npm audit` (`frontend/`) | 4 high, 2 moderate, 0 critical. No in-app exploit chain (see §6) |
| Semgrep | Not installed. Not executed |
| Gitleaks | Not installed. Not executed |
| OSV-Scanner | Not installed. Not executed |
| ESLint security rules | Not run (no install/change of tooling) |

No live production PostgREST calls were made (read-only; do not exploit production).

## 4. Confirmed vulnerabilities (new this run)

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended fix |
| --- | --- | --- | --- | --- | --- |
| VULN-001 | Critical | Unauthenticated-to-tenant cron RPC reopens recurring tasks in every organization | `supabase/migrations/20261213140000_batch67_task_create_recurrence_overdue.sql:490-568` | DEFINER body has no `auth.uid()` / `current_org_id()` / role check; `GRANT EXECUTE` to `authenticated`; SELECT is global | Revoke `authenticated` (cron/`service_role` only), matching `rpc_expire_abandoned_receipts` |
| VULN-002 | High | Same pattern injects overdue notifications (with task titles) cross-tenant | same file `:573-633` | DEFINER, no caller gate; inserts `deadline` notifications for every org; `p_as_of` changes the dedup day key | Revoke `authenticated`; cron-only |
| VULN-003 | Medium | `task_dependencies` SELECT is internal-wide, not project-scoped | `supabase/migrations/20261210130514_core_workflow_guards_and_chat_notifications.sql:78-82` | Policy = `is_internal()` + non-archived task; writes are correctly RPC-gated | Require `can_view_project` on both ends of the edge |
| VULN-004 | Medium | Any `calendar.update` manager can PATCH/DELETE every project-less org event | `backend/apps/domain/api.py:1786-1850` | `_visible_calendar_event` skips brand checks when `project_id` is null; PoC hijack+delete | Scope mutate/delete to organizer or managed-brand overlap; require a project on create |

### VULN-001 — Critical — `rpc_process_task_recurrences`

Batch 06.7 added a pg_cron job that calls this function daily, but also granted it to every `authenticated` role. The body loops `public.tasks` joined to `projects` **with no `organization_id` filter**, then sets `status = 'todo'` and rewrites dates.

**Attacker:** anyone who can obtain a Supabase JWT (client, employee, or signup session).  
**Impact:** cross-tenant task integrity — completed recurring work in every org can be reopened and shifted.

**CVSS (estimate):** 9.1 (AV:N/AC:L/PR:L/UI:N/S:C/C:N/I:H/A:H)

### VULN-002 — High — `rpc_notify_overdue_tasks`

Same grant and missing authz. Inserts notifications containing task titles and `/tasks?task=<uuid>` URLs to assignees, contributors, managers, and executives in **every** organization. Varying `p_as_of` changes the daily dedup key, so the attacker can flood inboxes.

**CVSS (estimate):** 8.2 (AV:N/AC:L/PR:L/UI:N/S:C/C:L/I:L/A:H)

### VULN-003 — Medium — `task_dependencies` SELECT

RLS allows any `is_internal()` user to read dependency edges for non-archived tasks. Task title/body stay behind `tasks_select`, but Brand A employees can collect Brand B task UUIDs.

**CVSS (estimate):** 5.0 (AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:N)

### VULN-004 — Medium — Django org-wide calendar mutate

Employee create of project-less events is now 403 (`calendar.update` required). Managers can still create org-wide events (listed to every internal user) and **any other manager** can rename or delete them. Isolated Django PoC: `mgr_hijack_event={status:200,title:Hijacked}`, `mgr_delete_foreign_org_event={status:200,gone:True}`.

Native `calendar_update` / `rpc_update_calendar_event` have the same null-project writable clause.

**CVSS (estimate):** 5.4 (AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:L/A:L)

## 5. Potential vulnerabilities requiring verification

These were traced and **not** raised as new MEDIUM+:

- Cross-brand manager assignment (`_eligible_memberships` / collaborator insert) — product intent; smoke tests treat org managers as assignable.
- Org-wide manager attendance inbox — Batch 06 HR design; MFA on decide.
- `rpc_post_general_expense` for any manager — Batch 07 policy + MFA.
- `task_dependencies` UUID leak completing older unscoped RPCs — possible oracle, not a standalone high-impact chain beyond VULN-003.
- Whether Batch 06.7 is applied on live Singapore (`rtlmuclxvwdmoziwnzri`). Docs as of 2026-12-10 say schema through `_85_` only. Later “release to main” commits exist; live apply was not probed.

## 6. Dependency vulnerability summary

`npm audit` in `frontend/` (this run):

| Advisory | Severity | In-app chain? |
| --- | --- | --- |
| react-router Link backslash / tab redirect / SSR `deserializeErrors` | high | No. SPA is not SSR; notification URLs are server-set |
| playwright SSL download / `@playwright/test` | high | Dev/CI only |
| vite optimized-deps `.map` path traversal; launch-editor Windows UNC | high | Local-dev |
| esbuild dev-server CORS | moderate | Local-dev |
| react-router-dom (via react-router) | moderate | Same as react-router |

No dependency finding is reported as a product vulnerability.

## 7. Authentication and authorization findings

**New:** VULN-001 and VULN-002 are authorization failures on DEFINER RPCs (no role/org/MFA). VULN-004 is broken object-level authorization on org-wide calendar rows.

**Still open (previously reported, not duplicated):**

- Unauthenticated login lockout (email-only, 15 minutes)
- Unthrottled `AllowAny` registration
- Organization settings GET / `organizations` SELECT readable by clients
- `brand_members` INSERT self-service for managers
- Unscoped / mismatched attachment create (Django + native remnants)
- Materials HTTPS links without host allowlist

**Confirmed fixed on this commit:**

- `BrandDetailView` uses `project_detail_qs` (no sibling-project leak)
- `ProjectListView.post` wrapped in `transaction.atomic()`; ineligible primary manager does not persist
- Employee calendar **create** is 403
- Project `primary_manager_id` = client rejected (400)
- Demo Super Admin password is not in current `Login.tsx`
- `rpc_create_brand` is SA/CEO + MFA; `rpc_search` is `SECURITY INVOKER`
- MFA admin delete Edge Function is disabled (403)

## 8. Brand-level data isolation findings

**New:** VULN-003 (cross-brand task UUID graph). VULN-004 (cross-brand write to shared org calendar). VULN-001/002 are **cross-tenant**, which is worse than brand isolation.

**Still open:** manager self-insert into other brands’ `brand_members`; attachment share/delete/null-scope RPCs from earlier scans unless later migrations fully replaced them (`rpc_delete_attachment` now goes through trash + MFA).

Chats, written reports, completion-file binding, and client portal material IDs returned 404 in the isolated Django PoC for cross-brand IDORs.

## 9. Remediation priority

1. **Done (VULN-001/002):** Revoke `authenticated` on `rpc_process_task_recurrences` / `rpc_notify_overdue_tasks`; grant `service_role` only (`20261214120000_security_scan_vuln_remediation.sql`). Live Singapore already has Batch 06.7; apply this migration (no history reset).
2. **Done (VULN-003):** `task_dependencies` SELECT requires `can_view_project` on both ends.
3. **Done (VULN-004):** Project-less calendar mutate/delete = organizer or SA/CEO (Django + RLS/RPC).
4. **Backlog (already filed):** lockout keyed by IP+email; throttle register; client-hide org contacts; brand_members self-insert; materials host allowlist / require project on upload.

## 10. Limitations and unscanned areas

- No Semgrep, Gitleaks, or OSV-Scanner (binaries not present; packages not installed).
- No production PostgREST invocation of the new RPCs.
- Live Singapore schema version after 2026-12-10 was not re-verified.
- Django dumpdata backup remains Super Admin-only; not treated as a lower-privilege issue.
- Tests, local listeners, and prototype-only mocks were not scored as production vulns.

## 11. PoC notes

- **VULN-001 / VULN-002 / VULN-003:** SQL code-trace. A hosted PoC video is not feasible without writing into a live multi-tenant database. Isolated smoke SQL already calls `rpc_process_task_recurrences` as the owner and asserts tasks reopen (`supabase/tests/batch67_task_create_smoke.sql`).
- **VULN-004:** Isolated Django `APIClient` test. Log: `/opt/cursor/artifacts/django_security_poc.log`. No browser video (API-only).
