# MEMENTO OS — Vulnerability Scan Report

**Repository:** Memento-  
**Scanned commit:** `7f64616be91526353ccf38f57bab7e214a461386` (`Merge pull request #57 from Alvah999/integration/master-system`)  
**Run:** `bc-97cda43c-4b4d-49f0-92e8-a4730f819177`  
**Scan time (PST):** 2026-12-16T01:38:14-08:00  
**Mode:** Read-only audit. No application source fixes. No production PostgREST or login exploitation.

## 1. Executive summary

This run reviewed the Django API, native Supabase RLS/RPCs (through `20261214120000`), Edge Functions, frontend auth/MFA/device-trust, and `npm audit`.

**New confirmed findings: 2 total — 0 critical, 1 high, 1 medium.**

The highest-impact new issue is a privilege inversion on `profiles` RLS: Super Admin and CEO need JWT `aal2` to PostgREST-select org directory PII, but any **employee** session that passes `workspace_session_allowed()` can `SELECT` every non-client profile in the organization, including **email and phone**. The official SPA directory RPC (`rpc_workspace_directory`) omits those fields; the Data API does not.

The Django twin is `DirectoryView`: employees may `GET /api/v1/directory/` (tested) and receive `person()` objects with emails for every internal user, including Super Admin. `PeopleView` self-scopes employees; `ReportView` kind `employees` is Super Admin + MFA. The default directory path does not.

Previously reported items (login lockout, unthrottled register, materials phishing, unscoped attachments, brand mismatch, `brand_members` self-insert, share/delete RPCs, calendar org-wide rows, `workspace_session_allowed` AAL1, and others) were re-checked and **not re-reported**. VULN-001–004 remain remediated in `20261214120000` / Django `_require_calendar_event_mutate`. `rpc_post_ledger` now requires `can_view_project` (migration `20261210141237`).

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Frontend (`frontend/src`) | Login, MFA/device-trust, Materials/Portal links, Reports TipTap, People/directory adapters, Vercel env examples |
| Django API (`backend/apps/domain/api.py`, `access.py`, accounts, CORS/CSRF) | Auth, directory, people, chats, calendar, attachments, reports, backup, registration, client portal |
| Supabase SQL | Latest replaces of profiles/memberships RLS, device trust, workspace MFA gate, chat RPCs, batch 06.5–07, VULN remediation |
| Edge Functions | `device-trust`, `admin-user-ops`, `admin-notify`, `registration-decide`, `mfa-admin-delete-factor` (disabled) |
| Dependencies | `npm audit` in `frontend/` |
| Production notes | Did not call live PostgREST or submit credentials to production |

## 3. Tools executed and results

| Tool | Result |
| --- | --- |
| Manual code-trace (SQL + Django call chains) | Primary method. Confirmed RLS predicates, GRANTs, Django views, SPA callers |
| `npm audit` (`frontend/`) | 4 high (`react-router`, `playwright`, `@playwright/test`, `vite`), 2 moderate (`esbuild`, `react-router-dom`). No in-app exploit chain (SPA is not SSR; vite/esbuild/playwright are toolchain) |
| Semgrep | Not installed. Not executed |
| Gitleaks | Not installed. Not executed |
| OSV-Scanner | Not installed. Not executed |
| ESLint security rules | Not run (no install/change of tooling) |
| Django APIClient PoC | Django not installed in this environment. Not executed |

No live production PostgREST calls were made (read-only; do not exploit production).

## 4. Confirmed vulnerabilities (new this run)

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended fix |
|---|---|---|---|---|---|
| VULN-005 | High | Employee PostgREST SELECT on `profiles` returns org-wide staff email and phone, bypassing the AAL2 directory PII gate used for executives | `supabase/migrations/20261205161000_68_profiles_select_exec_require_aal2.sql:20-31` | Employee clause has no `aal` check; exec clause requires `aal2`; `GRANT SELECT` on all columns; `rpc_workspace_directory` omits email/phone | Restrict employee SELECT to self or shared project/brand; column-restrict email/phone to managers/exec+AAL2 |
| VULN-006 | Medium | `DirectoryView` serializes every internal user's email to employees via `person()` | `backend/apps/domain/api.py:2888-2898` | Unfiltered membership query for any INTERNAL caller; `person()` always includes email; tests allow employee GET and only assert `clients: []` | Return `{id, name, role}` for employees; keep email on manager/CRM responses only |

### VULN-005 — High — `profiles_select_self` employee directory PII

Migration 68’s comment states AAL1 Super Admin / CEO must not PostgREST-select org directory PII. The executive disjunct requires `auth.jwt()->>'aal' = 'aal2'`. The employee disjunct requires only `organization_id_shared` plus an active non-client membership — **no AAL check**. `profiles` stores `email` and `phone`. `GRANT SELECT` is table-wide.

`rpc_workspace_directory` (the SPA `/people` path) projects name, position, role, brands, and open-task counts only. Direct `GET /rest/v1/profiles?select=id,email,phone,first_name,last_name` is the bypass.

**Attacker:** authenticated employee (AAL2, or AAL1 after TOTP enrollment via the already-reported `workspace_session_allowed` short-circuit).  
**Impact:** org-wide staff email and phone, including Super Admin and other brands’ managers. Feeds password spraying and the already-reported email-keyed login lockout.

**CVSS (estimate):** 7.1 (AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:L) — confidentiality of directory PII plus enabling targeted lockout.

### VULN-006 — Medium — Django `DirectoryView` `person()` emails

`GET /api/v1/directory/` without `brand_id` loads every active non-client membership and serializes `person(user)`, which includes `email`. Clients are correctly stripped for employees (`clients: []`, tested). Staff emails are not. `PeopleView` filters employees to self; `ReportView` `employees` requires Super Admin + MFA. The SPA types directory people as `{id, name}` but still receives emails in JSON.

**CVSS (estimate):** 5.7 (AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:L)

## 5. Potential vulnerabilities requiring verification

| Item | Why not reported |
| --- | --- |
| `npm audit` react-router / vite / playwright | No in-app chain: SPA is not SSR; notification URLs are server-set; vite/esbuild/playwright are local/CI |
| Group/direct chat `rpc_send_chat_message` still joins `projects` | Inserts fail closed (`read_only`) rather than leaking; Django group POST can 500 on `conversation.project.members` (availability bug, not a complete authz chain) |
| Device-trust CORS `*.mementos*.vercel.app` | First-party pattern; cookie is HttpOnly + SameSite=Lax; minting still requires fresh AAL2 |
| TipTap `body_html` | StarterKit/ProseMirror typically strips scripts; no demonstrated stored-XSS chain |
| `PeopleView.teams` `person()` emails | Subset of VULN-006; not filed separately |

## 6. Dependency vulnerability summary

`npm audit` in `frontend/`: **4 high, 2 moderate, 0 critical**.

| Package | Severity | Notes |
| --- | --- | --- |
| `react-router` / `react-router-dom` | high / moderate | Advisory class is SSR `deserializeErrors` / open-redirect. This app is a client SPA. |
| `vite` | high | Dev-server `.map` / Windows launch-editor. Not a production SPA runtime chain. |
| `esbuild` | moderate | Dev bundler. |
| `playwright` / `@playwright/test` | high | Test runner only. |

No dependency finding is reported as a product vulnerability.

## 7. Authentication and authorization findings

**New:** VULN-005 (RLS privilege inversion), VULN-006 (Django directory overshare).

**Still open (not re-reported):** unauthenticated login lockout keyed only on email; unthrottled registration; `workspace_session_allowed` treats verified TOTP enrollment as enough for AAL1 workspace RLS; production demo-password finding remains in memory until dismissed (current `Login.tsx` no longer ships the filler).

**Confirmed still remediated this commit:** Batch 06.7 cron RPCs revoked from `authenticated`; `task_dependencies` SELECT uses `can_view_project`; Django/Supabase project-less calendar mutate limited to organizer or SA/CEO; `rpc_post_ledger` requires `can_view_project`.

## 8. Brand-level data isolation findings

VULN-005/006 leak **cross-brand staff identity** (email/phone) inside one organization. They do not by themselves grant Brand B materials or ledger writes.

Previously reported brand isolation issues remain in memory (materials HTTPS phishing, unscoped executive materials, attachment brand mismatch, `brand_members` self-insert, share/delete RPCs, org-wide calendar visibility). BrandDetailView still uses `project_detail_qs`.

## 9. Remediation priority

1. **VULN-005** — Drop the ungated employee disjunct on `profiles_select_self`, or require `can_view_project` / shared-brand overlap, and column-restrict `email`/`phone`.
2. **VULN-006** — Stop using `person()` on employee directory responses; return `{id, name, role}` only.
3. **Already reported:** `workspace_session_allowed` must check JWT `aal` (or bound device trust), not merely that a verified TOTP factor exists.
4. **Already reported:** Key login lockout on IP+email; throttle registration.
5. **Already reported:** Remove `brand_members` self-insert; require `can_manage_brand` (or SA/CEO) only.

## 10. Limitations and unscanned areas

- Django was not installed here, so no new APIClient PoC logs.
- Production Singapore schema apply beyond docs-listed batches was not probed.
- Semgrep, Gitleaks, and OSV-Scanner are not installed.
- No production credentials were used; native-path exploitability is code-traced (GRANT + latest RLS policy + SPA/PostgREST reachability).
