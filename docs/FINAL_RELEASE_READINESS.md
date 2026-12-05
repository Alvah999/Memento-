# MEMENTOS OS — Final integration & production release readiness

**QA update:** 2026-12-05 23:45 Asia/Ulaanbaatar  
**Integrated commit:** `cursor/final-release-cc9a` @ tip (mig 66 + ACL/RBAC/completion + admin lockout / decide atomic)  
**Base:** stacked tip `8e5940b` (`cursor/mementos-theme-accent-bf44` with #35–#41 merged)  
**+ cherry-picks:** Agent 01 MFA `2f13dac…572b39f` (migrations 58–61), Agent 03 UI `c378d4d`, TS mime dedupe  
**+ security:** migs `62`–`72`; Django ACL + completion/decide atomicity; admin lockout non-staff fix; hide archived attachment links  
**Verdict:** **NO-GO for production promotion** — TC-001/seed/WAF/security follow-ups landed; `mementos.vercel.app` still off-team; TC-002 live MFA approval still blocked; owner cutover required

Classification: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive summary

Final release branch consolidates the approved stack (#28 lineage through #41 on theme-accent), Super Admin MFA/multi-brand (PR #43 tip), and pilot UI themes (PR #44). Frontend build **PASS**. Django domain suite **31 OK**. Singapore migrations through **72**.

Brevo SMTP unblocked Auth confirmation. TC-001 **PASS** with real verify; pending request re-verified. Pilot CEO/employee/client memberships + sample project seeded (`in_progress`). WAF deny cleared on `mementos-app.vercel.app`. Live CEO `rpc_project_approve` **PASS** after mig 65. Security/Bugbot ACL + completion defects **PASS** (tests + mig 66).

Production remains on `main` `648700d`. **No production promotion performed.**

---

## Target URLs (verified this pass)

| URL | HTTP | Maps to | Notes |
|-----|------|---------|-------|
| `https://mementosadmin.vercel.app` | **200** | Vercel project `mementos-admin` | Production alias (still serving `main` until cutover) |
| `https://mementos-app.vercel.app` | **200** | Same project | WAF deny **deactivated**; title MEMENTO OS |
| `https://memento-os-omega.vercel.app` | **403** | Same project | Intentional WAF deny (legacy) |
| `https://mementos.vercel.app` | **200** | **Other team/project** | Title `React App`; `add_project_domain` → **409 owned-on-other-team** |
| `https://mementos-admin.vercel.app` | **307→login** | Outside listed domains | Distinct from `mementosadmin` |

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
| TC-001 Registration | **PASS (P)** | Signup HTTP 200; Brevo; real `/verify`; pending `c76ce19f-…` re-verified; `/opt/cursor/artifacts/tc001_pass_evidence.md`, `tc001_pending_reverify.md` |
| TC-002 Registration approval | **BLOCKED (P)** / **PASS (SQL)** | Needs Super Admin **aal2** session; `rpc_registration_decide` MFA-gated |
| TC-003 Project create | **PASS (L)** / **PASS (seed P)** | Seed project `Pilot Blush Launch` present |
| TC-004 CEO project approve | **PASS (L)** / **PASS (P)** | Live CEO JWT → `rpc_project_approve` → `in_progress` after mig 65 |
| TC-005–009 Task path | **PASS (L)** | `test_pilot_tc` / workflow |
| TC-010 Reports | **PASS (L partial)** / **UNTESTED (P native)** | |
| TC-011 Project complete | **PASS (L)** | Completion submit atomicity regression OK |
| Roles five-way live | **PASS (seed)** | super_admin, ceo, manager, employee, client active |
| Multi-brand Manager | **PASS (seed)** | `aalvah31@gmail.com` on all 4 brands |
| Super Admin Dashboard | **PASS (code)** / **BLOCKED (aal2 E2E)** | |
| Separate app URLs | **PARTIAL** | `mementosadmin` + `mementos-app` OK; **`mementos.vercel.app` still off-team** |
| Frontend build | **PASS** | `/opt/cursor/artifacts/final_frontend_build.log` |
| Django domain + lockout tests | **PASS** | 37 OK — `/opt/cursor/artifacts/domain_tests_full.log` |
| Security follow-up | **PASS** | mig 66–72 + ACL/RBAC/completion/decide/lockout/report-link — `/opt/cursor/artifacts/security_followup_evidence.md` |
| Tip Security Review | **PASS (reviewed)** | [Security Review](bc-04b9dde8-bf4b-5845-bd52-a3960019be33) — prior findings mitigated; no new MEDIUM/HIGH on reviewed set |
| Tip Bugbot | **PASS (dispositioned)** | [Bugbot](bc-6ca7f350-3043-5375-b43d-90fe06cd2341) HIGH/MEDIUM fixed except dual-run brand create form **HOLD** |
| CI (PR #47) | **PASS** @ `2143591` | tip green; follow-up tip pending after mig 71 |

---

## Singapore / Vercel config check

| Check | Result |
|-------|--------|
| Singapore healthy | **PASS** |
| Migrations 58–72 | **PASS** (72 applied this pass) |
| `rpc_project_approve` | **PASS** (live CEO) |
| Control board AAL1 PII | **PASS** — mig 62–64 |
| Profiles PostgREST SELECT (exec) | **PASS** — mig 68 aal2 for super_admin/ceo directory |
| Django /admin MFA gap | **PASS** — `ALLOW_DJANGO_ADMIN` default off when not DEBUG |
| Django report decide MFA | **PASS** — ceo/super_admin → `mfa_required` (Supabase path) |
| Auth signup email | **PASS** — Brevo SMTP |
| Brands / projects / roles | brands=4, project `Pilot Blush Launch` `in_progress`, five active roles |
| Pending regs | qa01 only (`c76ce19f-…`) |
| Prod SPA SHA | `648700d` main — **behind** final-release |
| Advisors (security) | INFO/WARN only (search_path, SECURITY DEFINER execute, leaked-password protection off) — no CRITICAL stop from this pass |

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
| QA / integration | **NO-GO for prod promote** — security follow-ups closed; domain + MFA approval + cutover remain |
| Owner production approval | **Required** |
