# MEMENTOS OS — Final integration & production release readiness

**QA update:** 2026-12-05 23:30 Asia/Ulaanbaatar  
**Integrated commit:** `cursor/final-release-cc9a` @ tip (see git; docs pin after mig 65)  
**Base:** stacked tip `8e5940b` (`cursor/mementos-theme-accent-bf44` with #35–#41 merged)  
**+ cherry-picks:** Agent 01 MFA `2f13dac…572b39f` (migrations 58–61), Agent 03 UI `c378d4d`, TS mime dedupe  
**+ security:** migs `62`–`65` (AAL board, org-scoped login_attempts, pending profiles SELECT aal2, `has_permission` org_role cast); Django attachment ACL — applied Singapore  
**Verdict:** **NO-GO for production promotion** — TC-001/seed/WAF progress landed; `mementos.vercel.app` still off-team; TC-002 live MFA approval still blocked; owner cutover required

Classification: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive summary

Final release branch consolidates the approved stack (#28 lineage through #41 on theme-accent), Super Admin MFA/multi-brand (PR #43 tip), and pilot UI themes (PR #44). Frontend build **PASS**. Django pilot TC + workflow **PASS**. Singapore migrations through **65**.

Brevo SMTP unblocked Auth confirmation. TC-001 **PASS** with real verify. Pilot CEO/employee/client memberships + sample project seeded. WAF deny cleared on `mementos-app.vercel.app`. Live CEO `rpc_project_approve` **PASS** after mig 65.

Production remains on `main` `648700d`. **No production promotion performed.**

---

## Target URLs (verified this pass)

| URL | HTTP | Maps to | Notes |
|-----|------|---------|-------|
| `https://mementosadmin.vercel.app` | **200** | Vercel project `mementos-admin` | Production alias (still serving `main` until cutover) |
| `https://mementos-app.vercel.app` | **200** | Same project | WAF deny **deactivated** this pass; title MEMENTO OS |
| `https://memento-os-omega.vercel.app` | **403** | Same project | Intentional WAF deny (legacy) |
| `https://mementos.vercel.app` | **200** | **Other team/project** | Title `React App`; `add_project_domain` → **409 owned-on-other-team** |
| `https://mementos-admin.vercel.app` | **307→login** | Outside listed domains | Distinct from `mementosadmin` |
| Preview tip | **200** | `mementos-admin-ikakbp64j-…vercel.app` | READY @ `7784d76` (+ pending mig-65 docs tip) |

Retain current production URL until owner-approved cutover.

---

## Existing assignment completion matrix

| Assignment / PR | Intent | In `final-release-cc9a`? | Status |
|-----------------|--------|--------------------------|--------|
| #28–#41 stack | UI / deploy / admin / lifecycle / files / pilot | Via theme-accent + tip | **PASS (code/L)** |
| #42 QA readiness | PILOT_READINESS | On `main` | **PASS** |
| #43 MFA + multi-brand | Migrations 58–61 + UI | Cherry-picked; SG applied | **PASS (SQL+code)** / **BLOCKED (MFA E2E approve)** |
| #44 Pilot UI themes | Four themes / mobile | Cherry-picked | **PASS (build)** |
| #46 Prior integrate 01+03 | Preview only | Superseded | **HOLD** |

---

## Requirements / TC results

| ID | Result | Evidence |
|----|--------|----------|
| TC-001 Registration | **PASS (P)** | Signup HTTP 200; Brevo send; real `/verify`; pending `c76ce19f-…`; `/opt/cursor/artifacts/tc001_pass_evidence.md` |
| TC-002 Registration approval | **BLOCKED (P)** / **PASS (SQL)** | Needs Super Admin **aal2** session; `rpc_registration_decide` MFA-gated |
| TC-003 Project create | **PASS (L)** / **PASS (seed P)** | Seed project `Pilot Blush Launch` present |
| TC-004 CEO project approve | **PASS (L)** / **PASS (P)** | Live CEO JWT → `rpc_project_approve` → `in_progress` after mig 65 |
| TC-005–009 Task path | **PASS (L)** | `test_pilot_tc` / workflow |
| TC-010 Reports | **PASS (L partial)** / **UNTESTED (P native)** | |
| TC-011 Project complete | **PASS (L)** | |
| Roles five-way live | **PASS (seed)** | super_admin, ceo, manager, employee, client active |
| Multi-brand Manager | **PASS (seed)** | `aalvah31@gmail.com` on all 4 brands |
| Super Admin Dashboard | **PASS (code)** / **BLOCKED (aal2 E2E)** | |
| Separate app URLs | **PARTIAL** | `mementosadmin` + `mementos-app` OK; **`mementos.vercel.app` still off-team** |
| Frontend build | **PASS** | `/opt/cursor/artifacts/final_frontend_build.log` |
| Django pilot TC+workflow | **PASS** | `/opt/cursor/artifacts/final_django_pilot.log` (4 OK) + domain tests 28 OK |
| CI (PR #47) | **PASS** | frontend, docs-guard, migrations-and-smoke, Vercel previews, Security Reviewer |

---

## Singapore / Vercel config check

| Check | Result |
|-------|--------|
| Singapore healthy | **PASS** |
| Migrations 58–65 | **PASS** (65 applied this pass) |
| `rpc_project_approve` | **PASS** (live CEO) |
| Control board AAL1 PII | **PASS** — mig 62–64 |
| Auth signup email | **PASS** — Brevo SMTP |
| Brands / projects / roles | brands=4, projects≥1 (`in_progress`), active ceo/manager/employee/client/super_admin |
| Pending regs | qa01 only (`c76ce19f-…`) |
| Prod SPA SHA | `648700d` main — **behind** final-release |

---

## Remaining blockers & owner actions

1. **Approve cutover** of `cursor/final-release-cc9a` tip → production aliases (explicit).  
2. **Move** `mementos.vercel.app` from other Vercel team/project onto `mementos-admin` (409 owned-on-other-team).  
3. **TC-002:** Super Admin completes MFA (aal2) and decides pending qa01 (`c76ce19f-…`).  
4. Optional: keep omega / `mementos-admin-app` WAF denies (intentional).  
5. Do **not** promote until owner signs cutover after domain move + TC-002.

---

## Sign-off

| Role | Status |
|------|--------|
| QA / integration | **NO-GO for prod promote** — live blockers reduced; domain + MFA approval remain |
| Owner production approval | **Required** |
