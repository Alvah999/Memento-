# MEMENTO OS — Vulnerability Scan Report

**Repository:** Memento-  
**Scanned commit:** `7f64616be91526353ccf38f57bab7e214a461386` (`Merge pull request #57 from Alvah999/integration/master-system`)  
**Run:** `bc-2a63d6cc-1284-497a-8f38-7c5854b3a2db`  
**Scan time (PST):** 2026-12-17T01:10:04-08:00  
**Mode:** Read-only audit. No application source changes. No fixes applied.

## 1. Executive summary

This run re-reviewed the Django API, native Supabase migrations through `20261214120000`, Edge Functions, frontend auth/materials surfaces, and frontend `npm audit`.

**New confirmed findings: 0 total — 0 critical, 0 high, 0 medium.**

The tree is unchanged from the 2026-12-15 and 2026-12-16 scans on this same commit. Previously filed items were re-traced and **not duplicated**. VULN-001–004 remain remediated in `supabase/migrations/20261214120000_security_scan_vuln_remediation.sql` (cron RPCs `service_role`-only; `task_dependencies` `can_view_project`; calendar mutate organizer/SA/CEO). Demo Super Admin password is not in current `Login.tsx`.

Highest-impact **already-filed** items that remain open in code: workspace RLS treating TOTP *enrollment* as AAL2 (`workspace_session_allowed`), employee PostgREST `profiles` SELECT of org emails/phones, Django `DirectoryView` emails, `brand_members` self-insert, unscoped/mismatched materials, login lockout, and unthrottled registration.

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Frontend (`frontend/src`) | Login/MFA, Files/Portal link handling, ReportEditor (TipTap schema), uploader, device-trust client, Vercel rewrites/headers |
| Django API (`backend/apps/domain/api.py`, `access.py`, accounts, CORS/CSRF) | Auth, attachments, chats, calendar, finance, people/directory, reports, backup, client portal, registration |
| Supabase SQL | Helpers/RLS, device trust, workspace MFA enrollment, chat participants, Batch 06–07 RPCs, VULN remediation, storage policies |
| Edge Functions | `admin-notify`, `admin-user-ops`, `device-trust`, `mfa-admin-delete-factor` (disabled), `registration-decide` |
| Dependencies | `npm audit --omit=dev` in `frontend/` |
| Production notes | `docs/PRODUCTION_LIVE.md` (2026-12-10: schema through `_85_`; later batches in-repo may not be live) |

## 3. Tools executed and results

| Tool | Result |
| --- | --- |
| Manual code-trace (SQL + Django + Edge + SPA call chains) | Primary method |
| `npm audit --omit=dev` (`frontend/`) | 1 high, 1 moderate, 0 critical. No in-app exploit chain (see §6) |
| Semgrep | Not installed. Not executed |
| Gitleaks | Not installed. Not executed |
| OSV-Scanner | Not installed. Not executed |
| ESLint security rules | Not run (no install/change of tooling) |

No live production PostgREST or Django calls were made (read-only; do not exploit production).

## 4. Confirmed vulnerabilities (new this run)

None. No new MEDIUM/HIGH/CRITICAL finding with a complete, distinct attack chain was validated on this commit.

## 5. Potential vulnerabilities requiring verification

Traced and **not** raised as new MEDIUM+ (duplicate, mitigated, or below bar):

- `PeopleView` still includes `person()` emails on `teams` after self-scoping employee profiles — same PII class as already-filed DirectoryView (#35)
- Native materials upload does not mirror Django’s SVG/HTML extension block; Files preview uses `<img>` for `image/*` (including SVG) and iframe only for PDF mime — no demonstrated stored XSS chain
- Device-trust CORS allows `https://mementos.vercel.app` (unowned in Django CSRF blocklist); `SameSite=Lax` HttpOnly cookie is not sent on cross-site `fetch`
- TipTap `ReportEditor` parses `body_html` through a heading/table schema (no Link/`javascript:` extension) — script tags are not a reliable XSS path
- `require_privileged_mfa` still accepts `aal2` without AMR when totp age is null (fixture path); production GoTrue TOTP JWTs carry `amr`
- Whether Singapore live has applied migrations after `_85_` (including `20261214120000`) was not probed

## 6. Dependency vulnerability summary

`npm audit --omit=dev` in `frontend/` (this run):

| Advisory | Severity | In-app chain? |
| --- | --- | --- |
| react-router Link backslash / tab redirect / SSR `deserializeErrors` / ReDoS | high | No. SPA is not SSR; in-app navigation is not an open-redirect sink for attacker URLs |
| react-router-dom (via react-router) | moderate | Same as react-router |

No dependency finding is reported as a product vulnerability.

## 7. Authentication and authorization findings

**New this run:** none.

**Still open (previously reported, not duplicated):**

- Workspace RLS: verified TOTP *enrollment* allows AAL1 JWT data access (`workspace_session_allowed`) — HIGH #33
- Employee PostgREST `profiles` SELECT of org-wide email/phone — HIGH #34
- Django `DirectoryView` `person()` emails for every internal user — MEDIUM #35
- Unauthenticated login lockout (email-only, 15 minutes)
- Unthrottled `AllowAny` registration
- Organization settings GET / `organizations` SELECT readable by clients
- `brand_members` INSERT self-service for managers
- Unscoped / mismatched attachment create (Django + native remnants)
- Materials HTTPS links without host allowlist
- Django calendar create of project-less events (employee create 403; org-wide visibility residual)

**Confirmed still remediated on this commit:**

- `rpc_process_task_recurrences` / `rpc_notify_overdue_tasks` not executable by `authenticated`
- `task_dependencies` SELECT requires `can_view_project` on both ends
- Project-less calendar mutate/delete = organizer or SA/CEO (Django + RLS/RPC)
- `BrandDetailView` uses `project_detail_qs`
- `ProjectListView.post` wrapped in `transaction.atomic()`
- `rpc_create_brand` is SA/CEO + MFA
- Demo Super Admin password is not in current `Login.tsx`
- MFA admin delete Edge Function remains 403 disabled
- Storage `materials_read` gated by `can_read_attachment` on path UUID

## 8. Brand-level data isolation findings

**New this run:** none.

**Still open:** manager self-insert into other brands’ `brand_members`; attachment share/delete/null-scope RPCs from earlier scans unless a later live apply fully replaced them (`rpc_delete_attachment` in-repo now goes through trash + MFA). Cross-brand manager assignment via `_eligible_memberships` remains product intent.

## 9. Remediation priority

The five highest-leverage remaining fixes (already filed; do not implement until approved):

1. **Workspace AAL:** Require JWT `aal = aal2` (or bound device trust) in `workspace_session_allowed`; enrollment alone must not unlock RLS.
2. **Directory PII:** Align employee `profiles_select_self` and Django `DirectoryView` / People team payloads with the AAL2 exec directory gate (self-only or names without email/phone).
3. **`brand_members` INSERT:** Drop `(user_id = auth.uid() and is_manager())`; require `can_manage_brand` or SA/CEO + MFA RPC.
4. **Materials:** Require a project on create; reject `p_brand_id` that does not match `project.brand`; allowlist HTTPS hosts.
5. **Auth abuse:** Key lockout by IP+email; throttle registration; do not set Django `email_verified = True` on unauthenticated signup.

## 10. Limitations and unscanned areas

- No Semgrep, Gitleaks, or OSV-Scanner (binaries not present; packages not installed).
- No production PostgREST or Django invocation.
- Live Singapore schema version after 2026-12-10 was not re-verified.
- Tests, local listeners, and prototype-only mocks were not scored as production vulns.
- `npm audit` omitted `dev` dependencies (Playwright/Vite local-dev advisories from prior full audits are out of production SPA runtime).
