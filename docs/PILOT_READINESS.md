# MEMENTOS pilot readiness

**Deadline:** 2026-12-03 18:00 (Asia/Ulaanbaatar)  
**QA / integration lead update:** 2026-12-03 02:11 UTC  
**Git SHA tested:** `91a8e18` (`main`) + local suite on `cursor/pilot-readiness-qa-cc9a`  
**Release decision:** **NO-GO — do not deploy / do not promote**

Classification key: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive verdict

Pilot is **not ready**. Critical production defects block authenticated use:

1. **Django API down:** `https://memento-os-api.vercel.app/api/v1/auth/login/` → HTTP 500. Runtime: SQLite `unable to open database file` because production env has **no** `SUPABASE_DB_URL` / `DATABASE_URL`.
2. **Legacy SPA blocked:** `https://memento-os-omega.vercel.app` → HTTP 403 (`x-vercel-mitigated: deny`) even with Vercel share link.
3. **Singapore data not pilot-ready:** brands/projects wiped (`domain_brand=0`, `domain_project=0`, `projects=0`). Active membership: `aaminkhuslen@gmail.com` (`super_admin`). Demo five-role set is gone / suspended.
4. **CEO project-approval gate** required by TC-004 exists only on unmerged stack (`rpc_project_approve` on Singapore; PR #38). **Not on `main` Django API.**
5. **Agent PR stack #28→#40 not merged** (and must not be force-merged before fixes). PR #28 author still marks production NO-GO pending authenticated acceptance.

Local Django regression + dedicated TC harness on SQLite: **PASS** (API contract). That does **not** clear production pilot.

---

## Stable pilot URL

| Candidate | Status | Notes |
|-----------|--------|-------|
| `https://memento.aaminkhuslen.workers.dev` | **Candidate SPA (HTTP 200)** | Cloudflare Worker `memento`; bundle embeds Singapore + supabase mode. **Auth/E2E UNTESTED** (no pilot credentials; empty project data). |
| `https://memento-os-omega.vercel.app` | **FAIL** | WAF deny 403 |
| `https://memento-os-api.vercel.app` | **FAIL** | Login 500 (SQLite fallback) |
| `https://mementos-admin.vercel.app` | Separate Next admin | Login page 200; not the agency workspace SPA |
| PR #28 preview `memento-os-git-cursor-me-…vercel.app` | Preview only | HTTP 200 shell; not a stable pilot |

**Pilot URL recommendation:** treat `https://memento.aaminkhuslen.workers.dev` as the only reachable MEMENTO SPA, but **do not call it pilot-stable** until (a) Auth login works for all five roles, (b) seed data restored, (c) API or native supabase path verified end-to-end, (d) owner approval.

---

## TC-001 … TC-011

Evidence scopes: **L** = local Django SQLite suite (`apps.domain.test_pilot_tc` + regression). **P** = production/live.

| ID | Flow | Result | Evidence |
|----|------|--------|----------|
| TC-001 | Registration | **PASS (L)** / **BLOCKED (P)** | L: register 201, pending login 403. P: API login/DB path broken; Singapore Auth not exercised for new hire. |
| TC-002 | Registration approval | **PASS (L)** / **BLOCKED (P)** | L: super_admin approve → employee login. CEO denied 403. P: blocked by API/DB. |
| TC-003 | Project creation | **PASS (L)** / **BLOCKED (P)** | L: manager creates `planned` project. P: zero brands/projects in Singapore; API 500. |
| TC-004 | CEO approval (project start/complete gate) | **FAIL (L main)** / **UNTESTED (P native)** | L/`main`: manager can `start` without CEO queue — **missing product gate**. Singapore has `rpc_project_approve` / `rpc_project_request_completion` (PR #38 stack) but **live E2E not run**. |
| TC-005 | Task assignment | **PASS (L)** / **BLOCKED (P)** | L: manager assigns employee. P: blocked. |
| TC-006 | Submission | **PASS (L)** / **BLOCKED (P)** | L: submit-review → `in_review` + pending approval. P: blocked. |
| TC-007 | Revision | **PASS (L)** / **BLOCKED (P)** | L: CEO `request-revision` → `revision`. P: blocked. |
| TC-008 | Resubmission | **PASS (L)** / **BLOCKED (P)** | L: start + submit again → one pending approval. P: blocked. |
| TC-009 | Task approval | **PASS (L)** / **BLOCKED (P)** | L: CEO approve → task `done`. P: blocked. |
| TC-010 | Report submission | **PASS (L partial)** / **UNTESTED (P)** | L: personal report lists assignee work; finance report manager-only; employee finance 403. Native `rpc_report_submit` on Singapore **not E2E tested**. Written-report submit UI lives on unmerged #39. |
| TC-011 | Project completion | **PASS (L)** / **BLOCKED (P)** | L: manager `complete` → `done` when tasks done. P: blocked. CEO completion gate (stack) **UNTESTED**. |

**Never mark untested production paths as completed.** Local PASS ≠ pilot PASS.

---

## Five roles

| Role | Local login + scope | Production |
|------|---------------------|------------|
| Super Admin | **PASS** | **BLOCKED** — API 500; Singapore membership only for `aaminkhuslen@gmail.com` |
| CEO | **PASS** (task approve/revise) | **BLOCKED** — no active CEO seed |
| Manager | **PASS** | **BLOCKED** |
| Employee | **PASS** | **BLOCKED** — `admin@memento.mn` present as suspended employee only |
| Client | **PASS** (portal isolation in regression) | **BLOCKED** — no client seed |

---

## Unauthorized access

| Check | Result | Evidence |
|-------|--------|----------|
| Anonymous → `/api/v1/projects/` | **PASS (L)** / **PASS (P header)** | L: 401/403. P: 403 (no session). |
| Client → staff projects/chats/finance | **PASS (L)** | 403 / isolation tests in `apps.domain.tests` |
| Employee → finance / registration approve | **PASS (L)** | 403 |
| CEO → registration approve | **PASS (L)** | 403 |
| Production deep ACL matrix (RLS live as each role) | **UNTESTED** | No working multi-role sessions |

---

## CI & integrated regression

| Check | Result |
|-------|--------|
| `manage.py test apps.domain config` (incl. pilot TC) | **PASS** — 35 tests OK |
| `manage.py test config.test_origins` | **PASS** — 2 OK |
| `npm run build` (`frontend`) | **PASS** |
| docs-guard required files | **PASS** (plus this file) |
| GitHub Actions on `main` `91a8e18` | frontend **success**, docs-guard **success**, supabase-ci **success** (prior), Cloudflare Workers Builds **failure** on check run |
| Local Supabase Docker CI | **BLOCKED** — Docker not available on this agent |
| Production integrated E2E TC-001…011 | **BLOCKED** |
| PR #42 CI (head `fc832f2`) | GitHub `frontend`/`docs-guard` **PASS**; **FAIL** Workers Builds + Vercel `memento-os-api` (root causes below; fixes in follow-up commit) |

### CI failure root causes (PR #42)

| Check | Root cause | Remediation |
|-------|------------|-------------|
| Vercel – memento-os-api | `collectstatic` → `STATIC_ROOT` unset | Set `STATIC_ROOT = BASE_DIR / "staticfiles"` in `backend/config/settings.py` |
| Workers Builds: memento | Preview trigger `build_command` empty → `wrangler preview` without `frontend/dist` | Set preview trigger + `previews_base_config.build_command` to `npm run cf:build` (Cloudflare Builds API) |

Artifacts: `/opt/cursor/artifacts/django_regression.log`, `pilot_tc.log`, `frontend_build.log`, `prod_login_error.json`.

---

## Agent change review (merge gate)

Stacked open work (do **not** merge without Amka approval):

| PR | Branch | Base | Review | Merge decision |
|----|--------|------|--------|----------------|
| #28 | `cursor/mementos-ui-integration-bf44` | `main` | Automation later APPROVED; author **NO-GO** until auth acceptance | **HOLD** |
| #33…#36 | theme / admin / Vercel wipe stack | stacked | Not re-validated this pass | **HOLD** |
| #38 | project/calendar + CEO lifecycle | stack | `mergeable_state=unstable`; claims SG migrations 43/44 | **HOLD** — CEO gate needed for TC-004 but stack incomplete |
| #39 | native reports | stack | Report submit RPCs present in SG | **HOLD** |
| #40 | files/deliverables | stack top | `unstable` | **HOLD** |

**Merge action taken this cycle:** none (cannot/should not merge; production already diverged).  
**Deploy action taken:** none (explicit: do not deploy without approval).

---

## Backup & rollback procedure (pilot)

### Backup (before any further prod DDL/DML)

Follow [`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md):

1. Dashboard backup timestamp for `rtlmuclxvwdmoziwnzri`.
2. Encrypted `pg_dump` (custom format) off-repo; record SHA-256 of ciphertext.
3. Note Auth user count (currently 3) and that Django `domain_*` business rows are empty after wipe.

### Rollback

| Layer | Action |
|-------|--------|
| SPA | Point traffic to last known good Worker version **or** Vercel alias only after WAF allow; set `VITE_DATA_BACKEND=django` only if Django API is restored with Postgres. |
| Django API | Restore `SUPABASE_DB_URL` (Singapore session pooler) on `memento-os-api`; redeploy; confirm login ≠ SQLite. |
| Supabase | Restore from encrypted dump onto an isolated target first; **never** blind-restore over Singapore without owner ACK. |
| Unmerged features | Keep stack off `main` until TC matrix green on a reachable URL. |

---

## Release blockers (must clear before GO)

1. Fix `memento-os-api` DB config (`SUPABASE_DB_URL`) — stop SQLite on Vercel.  
2. Restore or re-seed five-role pilot users + brands/projects (or document new credentials).  
3. Unblock or replace `memento-os-omega` (WAF) **or** formally adopt Workers URL after E2E.  
4. Land/test CEO project approval (TC-004) on the pilot backend in use.  
5. Authenticated browser pass of TC-001…011 on the chosen URL.  
6. Explicit Amka approval to merge stack and/or deploy.

---

## Sign-off

| Role | Status |
|------|--------|
| QA / integration lead | **NO-GO** |
| Owner deploy approval | **Required — not granted this cycle** |
