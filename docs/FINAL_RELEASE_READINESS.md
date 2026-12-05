# MEMENTOS OS — Final integration & production release readiness

**QA update:** 2026-12-05 22:05 Asia/Ulaanbaatar  
**Integrated commit:** `cursor/final-release-cc9a` (tip advances with profiles aal2 pending gate)  
**Base:** stacked tip `8e5940b` (`cursor/mementos-theme-accent-bf44` with #35–#41 merged)  
**+ cherry-picks:** Agent 01 MFA `2f13dac…572b39f` (migrations 58–61), Agent 03 UI `c378d4d`, TS mime dedupe  
**+ security:** migs `62`–`64` (AAL board, org-scoped login_attempts, pending profiles SELECT aal2); Django attachment ACL — applied Singapore  
**Verdict:** **NO-GO — prepare for owner approval; do not promote production**

Classification: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive summary

Final release branch consolidates the approved stack (#28 lineage through #41 on theme-accent), Super Admin MFA/multi-brand (PR #43 tip), and pilot UI themes (PR #44). Frontend build **PASS**. Django pilot TC + workflow **PASS** (CEO gates asserted). Singapore already has migrations through `20261203031854` (61).

Production remains on `main` `648700d` (docs-only relative to stack). **No production promotion performed.**

---

## Target URLs (verified this pass)

| URL | HTTP | Maps to | Notes |
|-----|------|---------|-------|
| `https://mementosadmin.vercel.app` | **200** | Vercel project `mementos-admin` (`prj_At12rT87KYRSHKmB4Gl2ylIAYqpZ`) | Production alias; currently serving `main` `648700d` (`dpl_4GYghBJw…`) |
| `https://mementos-app.vercel.app` | **403** | Same project domain | `x-vercel-mitigated: deny` (WAF) |
| `https://memento-os-omega.vercel.app` | **403** | Same project | WAF deny |
| `https://mementos.vercel.app` | **200** | **Not** in team project list | Title `React App` — separate/unowned project from this agent’s Vercel scope |
| `https://mementos-admin.vercel.app` | **307→login** | Outside listed domains for `mementos-admin` | Distinct from `mementosadmin` (no hyphen) |
| `https://memento-os-api.vercel.app` | login POST **403** CSRF without Referer | `memento-os-api` | Dual-run API; native SPA path is Supabase |

**Final preview (this branch):**  
`https://mementos-admin-7s57bni3q-aaminkhuslen-gmailcoms-projects.vercel.app` — deployment `dpl_5vrHT1qtJYNQeM8mDZaG5DCasq8J` READY @ `96e1b22`

Retain current production URL until owner-approved cutover.

---

## Existing assignment completion matrix

| Assignment / PR | Intent | In `final-release-cc9a`? | Status |
|-----------------|--------|--------------------------|--------|
| #28 UI integration | Workspace shell | Via theme-accent ancestry | **PASS (code)** / **UNTESTED (prod E2E)** |
| #29 Design upgrade | Customizable dashboard | Merged into UI lineage (historical) | **PASS (code)** |
| #30–#34 Living Door / responsive / theme | Auth + shell + accents | In theme tip | **PASS (code)** |
| #35 Vercel-only + wipe | Deploy mode | Merged into theme tip | **PASS (code)** |
| #36 Super Admin + RBAC | `/admin` console | In tip + AdminConsole | **PASS (code)** / **BLOCKED (live MFA UI)** |
| #38 Project/calendar lifecycle | CEO gates, views | In tip; Django TC updated | **PASS (L)** / **UNTESTED (P)** |
| #39 Native reports | Rich-text reports | In tip | **PASS (code)** / **UNTESTED (P)** |
| #40 Files & deliverables | Deliverables UX | In tip | **PASS (code)** / **UNTESTED (P)** |
| #41 Pilot core workflow | Submit path harden | In tip; workflow tests OK | **PASS (L)** |
| #42 QA readiness docs | PILOT_READINESS | On `main` | **PASS** (merged) |
| #43 MFA + multi-brand | Migrations 58–61 + UI | Cherry-picked; SG applied | **PASS (SQL+code)** / **BLOCKED (E2E)** |
| #44 Pilot UI themes | Four themes / mobile | Cherry-picked (conflicts resolved prefer deliverables) | **PASS (build)** / **UNTESTED (preview UI this pass)** |
| #46 Prior integrate 01+03 | Preview only | Superseded by this branch | **HOLD** (obsolete tip) |
| #2/#8/#9/#10/#20/#21/#26/#27 | Older / draft / Seoul / Gatekeeper | Not required for freeze SoR (Singapore) | **HOLD / out of freeze SoR** |

---

## Requirements / TC results

| ID | Result | Evidence |
|----|--------|----------|
| TC-001 Registration | **FAIL (P)** | Singapore signup → `Error sending confirmation email` (HTTP 500). Auth Hook misconfig from Dec 3 appears cleared; email/SMTP now blocks. |
| TC-002 Registration approval | **BLOCKED (P)** / **PASS (SQL)** | `rpc_registration_decide` MFA-gated; needs working signup + Super Admin aal2 session |
| TC-003 Project create | **PASS (L)** / **BLOCKED (P)** | Local OK; `projects=0`, managers=0 in SG |
| TC-004 CEO project approve | **PASS (L)** | Manager start 403; CEO `/approve` → `in_progress` |
| TC-005–009 Task path | **PASS (L)** | `test_pilot_tc` |
| TC-010 Reports | **PASS (L partial)** / **UNTESTED (P native)** | |
| TC-011 Project complete | **PASS (L)** | Manager `request-completion` → CEO `complete` |
| Roles five-way live | **BLOCKED** | Only active membership: `aaminkhuslen@gmail.com` super_admin |
| Multi-brand Manager | **BLOCKED** | managers=0; `rpc_admin_set_brand_memberships` MFA present |
| Super Admin Dashboard | **PASS (code)** / **BLOCKED (auth E2E)** | `/admin` console; AAL1 board PII mitigated (mig 62); live MFA E2E still blocked |
| Shared auth/DB/storage | **PASS (design)** | Single Singapore project `rtlmuclxvwdmoziwnzri`; SPA + admin same backend |
| Separate app URLs | **FAIL / BLOCKED** | `mementos.vercel.app` not attached to team `mementos-admin` project; `mementos-app` WAF 403 |
| Frontend build | **PASS** | `/opt/cursor/artifacts/final_frontend_build.log` |
| Django pilot TC+workflow | **PASS** | 3 tests OK — `/opt/cursor/artifacts/final_django_tc.log` |

---

## Singapore / Vercel config check

| Check | Result |
|-------|--------|
| Singapore healthy | **PASS** |
| Migrations 58–61 present | **PASS** (`20261203031854` et al.) |
| `rpc_project_approve` exists | **PASS** |
| MFA on decide / brand memberships | **PASS** |
| Control board AAL1 PII | **PASS (mitigated)** — mig 62–64: AAL1 triage only; org-scoped login_attempts; pending profile REST SELECT requires aal2 |
| Auth signup email | **FAIL** — confirmation email send error |
| Brands / projects / managers | brands=4, projects=0, managers=0, pending_regs=1 |
| Prod SPA SHA | `648700d` main — **behind** final-release |
| Dual-run API DB | Still risky without verified `SUPABASE_DB_URL` (prior SQLite 500); native path preferred |

---

## Remaining blockers & owner actions

1. **Approve cutover** of `cursor/final-release-cc9a` (tip after AAL+ACL security fixes) → production aliases (explicit).  
2. **Attach / create** `mementos.vercel.app` under the same Singapore SPA deployment (or document intentional second project + env parity).  
3. **Clear WAF** on `mementos-app.vercel.app` **or** drop it; keep `mementosadmin.vercel.app` as Admin/workspace alias until cutover succeeds.  
4. **Fix Auth email** (SMTP/Resend) so signup confirmation succeeds (TC-001).  
5. **Seed** CEO/Manager/Employee/Client active memberships + sample projects **or** provide credentials for E2E.  
6. Do **not** promote until TC-001/002 + role E2E green on preview.

---

## Sign-off

| Role | Status |
|------|--------|
| QA / integration | **NO-GO** — code integrated & locally verified; live blockers remain |
| Owner production approval | **Required** |
