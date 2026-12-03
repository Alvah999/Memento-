# MEMENTOS pilot readiness

**Deadline:** 2026-12-03 18:00 (Asia/Ulaanbaatar)  
**QA / integration lead update:** 2026-12-03 03:24 UTC  
**Git SHA tested (docs/QA harness):** `24eb048` (`cursor/pilot-readiness-qa-cc9a`)  
**Integrated preview SHA:** `f770fe5` (`cursor/pilot-integrate-01-03-cc9a` = Agent 01 `#43` + Agent 03 `#44`)  
**Release decision:** **NO-GO — do not deploy / do not promote**

Classification key: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive verdict

Pilot remains **NO-GO**. Agent 01 + Agent 03 were integrated on a preview-only branch (**PR #46**) and retested on the Vercel `mementos-admin` preview. UI theme work largely lands; **TC-001 registration fails on Singapore Auth** because a misconfigured Auth Hook calls `rpc_admin_set_role_permissions`. MFA gates for registration decide / admin PII reads are present in Singapore SQL, but authenticated MFA/approval E2E and multi-brand Manager E2E stay **BLOCKED** (no manager seed; no Super Admin session credentials for this agent).

Critical production blockers from the prior pass still stand:

1. **Django API down:** `https://memento-os-api.vercel.app/api/v1/auth/login/` → HTTP 500 (SQLite / missing `SUPABASE_DB_URL`).
2. **Legacy SPA blocked:** `https://memento-os-omega.vercel.app` → HTTP 403 WAF.
3. **Singapore Auth signup FAIL:** `POST /auth/v1/signup` → 500 `Error running hook URI: pg-functions://postgres/public/rpc_admin_set_role_permissions` (wrong function for an Auth Hook; requires dashboard/Auth config fix — **not applied**; no production change without approval).
4. **Seed gap:** `projects=0`, active `manager` memberships=`0`. Brands restored (Blush, Mogul, Mogul+, Nirgegen) but only `aaminkhuslen@gmail.com` (`super_admin`) holds brand_members.
5. **CEO project-approval gate** still only on unmerged stack vs `main` Django.

**No production promotion performed.**

---

## Agent 01 + Agent 03 integration (2026-12-03)

| Item | Detail |
|------|--------|
| Agent 01 | PR `#43` `cursor/auth-superadmin-security-8b40` — MFA split (`admin_require_super` vs `admin_require_super_mfa`); migrations 58–60 applied on Singapore |
| Agent 03 | PR `#44` `cursor/mementos-pilot-ui-0619` — four themes (White/Pink/Purple/Dark), mobile shell, chat/files usability |
| Integration branch | `cursor/pilot-integrate-01-03-cc9a` @ `f770fe5` (cherry-pick `c378d4d` onto `76a750c`) |
| Integration PR | [#46](https://github.com/Alvah999/Memento-/pull/46) → base `cursor/mementos-admin-gmail-bf44` (**HOLD** — preview only) |
| Vercel SPA preview | `https://mementos-admin-hm9xczowk-aaminkhuslen-gmailcoms-projects.vercel.app` (`dpl_9FNskaPPeAviCMF2y76P2XVDjYkm`, READY) |
| Vercel API preview | `https://memento-os-mzzp4is3j-aaminkhuslen-gmailcoms-projects.vercel.app` (READY; not used for native signup) |
| Frontend build (integrate) | **PASS** — `tsc` + `vite build` OK after `npm install` |
| Artifacts | `/opt/cursor/artifacts/integrate-preview-qa-demo.mp4`, `integrate-dark-theme.png`, `integrate-tc001-fail-desktop.png`, `integrate-tc001-fail-mobile.png`, `tc001_signup.json` |

### Retest matrix (integrated Vercel preview)

| Check | Result | Evidence |
|-------|--------|----------|
| Preview load / login shell | **PASS** | Share link HTTP 200; login shell renders MN; theme flash script present in HTML |
| Dark theme (login/register) | **PASS** | Four theme controls; dark → `html.dark` / `data-theme=dark`; body bg ≈ `rgb(11,12,18)`; persists to `/register` |
| Mobile cards / responsive shell | **PARTIAL / BLOCKED (authed)** | Logged-out 390×844: login/register no horizontal overflow. **FAIL UX:** after TC-001 error, mobile register card clips fields/error. Bottom nav / list cards **BLOCKED** (login wall; no session) |
| MFA (Agent 01) | **PASS (SQL gate)** / **BLOCKED (UI E2E)** | Singapore: `rpc_registration_decide`, `rpc_admin_table_rows`, `rpc_admin_list_tables`, `rpc_admin_get_role_permissions`, `rpc_admin_set_membership` call `admin_require_super_mfa`; `rpc_admin_control_board` remains **without** MFA (triage). UI enroll/aal2 **BLOCKED** — no Super Admin password for this agent |
| Registration approval (TC-002) | **PASS (SQL gate)** / **BLOCKED (E2E)** | Decide requires `admin_require_super_mfa()` and supports `p_brand_ids uuid[]`. Live approve UI **BLOCKED** (auth). Pending rows exist (`pending_regs=1`) but signup path currently broken for new applicants |
| Multi-brand Manager permissions | **BLOCKED** | Brands=4; active managers=0; brand_members only on super_admin. Cannot exercise manager brand scope live. Code path for multi-brand on approve present in `rpc_registration_decide` |
| TC-001 Registration (preview + Singapore Auth) | **FAIL** | Preview `/register` + direct `POST …/auth/v1/signup` → HTTP 500 hook URI `pg-functions://postgres/public/rpc_admin_set_role_permissions`. On-screen error matches. **Root cause:** Auth Hook mispoints at admin RBAC RPC (expects `jsonb` matrix + MFA super_admin), not a Before User Created / hook-compatible function |
| TC-002 on integrated preview | **BLOCKED** | Depends on working TC-001 + Super Admin MFA session |

---

## Stable pilot URL

| Candidate | Status | Notes |
|-----------|--------|-------|
| Integrated Vercel preview (PR #46) | **Preview only** | SPA READY; Auth signup **FAIL** (hook). Not pilot-stable. |
| `https://memento.aaminkhuslen.workers.dev` | Candidate SPA (HTTP 200) | Workers; not re-validated this pass after integrate |
| `https://memento-os-omega.vercel.app` | **FAIL** | WAF deny 403 |
| `https://memento-os-api.vercel.app` | **FAIL** | Login 500 (SQLite fallback) |
| `https://mementos-admin.vercel.app` | Production alias of SPA project | Do **not** promote integrate branch |

**Pilot URL recommendation:** unchanged — no stable authenticated pilot URL. Fix Auth Hook + seed roles before any GO.

---

## TC-001 … TC-011

Evidence scopes: **L** = local Django SQLite suite. **P** = production/live Singapore + previews.

| ID | Flow | Result | Evidence |
|----|------|--------|----------|
| TC-001 | Registration | **PASS (L prior)** / **FAIL (P integrate)** | Integrate preview + Singapore Auth signup 500 (hook). Artifacts: `integrate-tc001-fail-*.png`, `tc001_signup.json` |
| TC-002 | Registration approval | **PASS (L prior)** / **BLOCKED (P)** | MFA gate present on decide; E2E blocked (no session; signup broken) |
| TC-003 | Project creation | **PASS (L)** / **BLOCKED (P)** | `projects=0`; no manager |
| TC-004 | CEO approval (project start/complete gate) | **FAIL (L main)** / **UNTESTED (P native)** | Gate on stack only |
| TC-005 | Task assignment | **PASS (L)** / **BLOCKED (P)** | |
| TC-006 | Submission | **PASS (L)** / **BLOCKED (P)** | |
| TC-007 | Revision | **PASS (L)** / **BLOCKED (P)** | |
| TC-008 | Resubmission | **PASS (L)** / **BLOCKED (P)** | |
| TC-009 | Task approval | **PASS (L)** / **BLOCKED (P)** | |
| TC-010 | Report submission | **PASS (L partial)** / **UNTESTED (P)** | |
| TC-011 | Project completion | **PASS (L)** / **BLOCKED (P)** | |

**Never mark untested production paths as completed.** Local PASS ≠ pilot PASS.

---

## Five roles

| Role | Local login + scope | Production / integrate preview |
|------|---------------------|--------------------------------|
| Super Admin | **PASS** (L) | Membership active for `aaminkhuslen@gmail.com`; session E2E **BLOCKED** (no agent credentials) |
| CEO | **PASS** (L) | **BLOCKED** — no active CEO seed |
| Manager | **PASS** (L) | **BLOCKED** — managers=0 |
| Employee | **PASS** (L) | **BLOCKED** — `admin@memento.mn` suspended only |
| Client | **PASS** (L) | **BLOCKED** — no client seed |

---

## Unauthorized access

| Check | Result | Evidence |
|-------|--------|----------|
| Anonymous → `/api/v1/projects/` | **PASS (L)** / **PASS (P header)** | Prior: P 403 |
| Client → staff projects/chats/finance | **PASS (L)** | |
| Employee → finance / registration approve | **PASS (L)** | |
| CEO → registration approve | **PASS (L)** | |
| Production deep ACL matrix (RLS live as each role) | **UNTESTED** | No multi-role sessions |
| Authed routes without session (`/settings`, `/admin`, `/admin/requests`) | **PASS** | Redirect to `/login` on integrate preview |

---

## CI & integrated regression

| Check | Result |
|-------|--------|
| `npm run build` on integrate branch | **PASS** |
| Django `test_pilot_tc` on integrate tip | **N/A** — harness lives on QA branch only |
| Vercel `mementos-admin` integrate deploy | **PASS** READY |
| Vercel `memento-os-api` integrate deploy | **PASS** READY |
| Local Supabase Docker CI | **BLOCKED** — Docker unavailable here |
| Production integrated E2E TC-001…011 | **FAIL/BLOCKED** — see matrix |

---

## Agent change review (merge gate)

| PR | Branch | Base | Review | Merge decision |
|----|--------|------|--------|----------------|
| #28…#40 | UI / theme / admin / deliverables stack | stacked | Prior hold | **HOLD** |
| #41 | functionality | files stack | Not in this integrate | **HOLD** |
| #42 | QA readiness | `main` | Docs + harness | **HOLD** (docs only) |
| #43 | Agent 01 security | admin-gmail | MFA gates on SG | **HOLD** — do not merge/promote alone |
| #44 | Agent 03 UI | theme-accent | Themes/mobile | **HOLD** |
| #46 | QA integrate 01+03 | admin-gmail | Preview tested; reviews below | **HOLD** — preview only; **no prod promote**; **not approved** |

### Automated reviews on #46 (2026-12-03 ~03:21 UTC)

| Source | Severity | Finding | QA action |
|--------|----------|---------|-----------|
| Agentic Security Review | **HIGH** | `rpc_admin_control_board` + migration 60 intentionally stay on `admin_require_super()` (no AAL2). Board still returns full org PII (pending phones, member directory, `login_attempts`, audit). Settings prefers this RPC when `permissions.audit`. Broader than “registration triage.” | **HOLD** — human decision required (Agent 01 designed AAL1 triage vs MFA-on-all-PII). Do not merge/promote until Amka accepts risk or Agent 01 narrows payload / MFA-gates non-pending fields. |
| Approval Agent | — | Not approved (unresolved HIGH) | Reinforces **HOLD** |
| Bugbot | **MEDIUM** | `Chats.tsx` `loadChats` always sets page `loading` / clears on error → send refresh unmounts thread | Open on #46; Bugbot Autofix agent kicked off — do not race-fix here; re-verify after autofix lands |

**Merge action taken this cycle:** none to `main` / production.  
**Deploy action taken:** preview deploys only (automatic on push). **No production promote.**

---

## Backup & rollback procedure (pilot)

### Backup (before any further prod DDL/DML)

Follow [`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md):

1. Dashboard backup timestamp for `rtlmuclxvwdmoziwnzri`.
2. Encrypted `pg_dump` (custom format) off-repo; record SHA-256 of ciphertext.
3. Note Auth users and that `projects` remain empty; brands restored to 4.

### Rollback

| Layer | Action |
|-------|--------|
| SPA | Keep traffic off integrate preview; do not alias production to `#46` |
| Auth Hook | Remove/replace misconfigured Auth Hook pointing at `rpc_admin_set_role_permissions` (dashboard) after owner ACK |
| Django API | Restore `SUPABASE_DB_URL` on `memento-os-api`; redeploy |
| Supabase | Restore from encrypted dump onto isolated target first |
| Unmerged features | Keep stack off `main` until TC matrix green |

---

## Release blockers (must clear before GO)

1. **Fix Singapore Auth Hook** that invokes `rpc_admin_set_role_permissions` on signup (TC-001 FAIL).  
2. Fix `memento-os-api` DB config (`SUPABASE_DB_URL`) — stop SQLite on Vercel.  
3. Restore / seed five-role pilot users + projects (or document credentials for Super Admin MFA E2E).  
4. Unblock or replace `memento-os-omega` (WAF) **or** formally adopt Workers/preview URL after E2E.  
5. Land/test CEO project approval (TC-004) on the pilot backend in use.  
6. Authenticated browser pass of TC-001…011 + multi-brand Manager on the chosen URL.  
7. Resolve or accept Agentic Security Review **HIGH** on AAL1 `rpc_admin_control_board` PII dump (#46).  
8. Explicit Amka approval to merge stack and/or deploy.

---

## Sign-off

| Role | Status |
|------|--------|
| QA / integration lead | **NO-GO** (integrate retest; TC-001 **FAIL**; MFA/TC-002/multi-brand Manager **BLOCKED**; #46 Security HIGH + Bugbot MEDIUM open) |
| Owner deploy approval | **Required — not granted this cycle** |
