# MEMENTO OS — Vulnerability Scan Report

**Repository:** Memento-  
**Scanned commit:** `7f64616be91526353ccf38f57bab7e214a461386` (`Merge pull request #57 from Alvah999/integration/master-system`)  
**Run:** `bc-2a433cea-abc2-492a-9905-47251a5e25b4`  
**Scan time (PST):** 2026-12-15T01:09:28-08:00  
**Mode:** Read-only audit. No application source was modified. No production exploit.

## 1. Executive summary

This run reviewed code added after `fee276b` (approve-first device trust, workspace MFA enrollment, chat participants, and the VULN-001..004 remediation migration), re-traced still-open Django/Supabase controls, and ran `npm audit`.

**New confirmed findings: 1 total — 0 critical, 1 high, 0 medium.**

The production SPA requires login AAL2 (or a bound 7-day device-trust cookie) for employees, managers, CEO, and Super Admin. The new server gate `workspace_session_allowed()` does not. After a user has a verified TOTP factor, any password-only AAL1 JWT satisfies RLS via `current_membership()`. An attacker who steals that password can call PostgREST directly and read workspace data without a TOTP challenge. Privileged RPCs still call `require_privileged_mfa()`.

VULN-001..004 from 2026-12-14 are **remediated in tree** by `supabase/migrations/20261214120000_security_scan_vuln_remediation.sql` and Django `_require_calendar_event_mutate`. They were not re-reported. Prior open items (lockout, unthrottled register, brand_members self-insert, materials phishing, and others) were re-checked and **not duplicated**.

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Frontend (`frontend/src`) | Login, MFA gate (`sessionMfaRequiredAtLogin` / `ensureSessionMfa`), device-trust client, Materials/Portal links, `Login.tsx` (no demo password) |
| Django API | New chat create/candidates/participants, calendar mutate helper, attachment bind, CORS/CSRF, AllowAny login/register |
| Supabase SQL | `20261214090000_auth_approve_first_device_trust.sql`, `20261214110000_workspace_requires_mfa_enrollment.sql`, `20261214120000_security_scan_vuln_remediation.sql`, `20261213121000_chat_participant_authorization.sql`, `20261213200000_admin_registration_enrollment.sql`; re-check of cron RPC grants |
| Edge Functions | `device-trust` (verify_jwt=false, user JWT checked in-body), `admin-user-ops`, `admin-notify`, `registration-decide`, `mfa-admin-delete-factor` (still disabled) |
| Dependencies | `npm audit` in `frontend/` |
| Prior findings | All 32 records in automation memory; no duplicates filed |

## 3. Tools executed and results

| Tool | Result |
| --- | --- |
| Manual code-trace (SQL + Django + SPA call chains) | Primary method |
| `npm audit` (`frontend/`) | 4 high + 2 moderate with `--omit=dev` showing 1 high + 1 moderate on runtime deps. No in-app chain (see §6) |
| Semgrep | Not installed. Not executed |
| Gitleaks | Not installed. Not executed |
| OSV-Scanner | Not installed. Not executed |
| ESLint security rules | Not run (no install/change of tooling) |

No live production PostgREST or Auth token grant was performed.

## 4. Confirmed vulnerabilities (new this run)

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended Fix |
|---|---|---|---|---|---|
| VULN-005 | High | Workspace RLS treats TOTP enrollment as sufficient for AAL1, bypassing the production login AAL2 gate | `supabase/migrations/20261214110000_workspace_requires_mfa_enrollment.sql:51-59` | `workspace_session_allowed` returns true if a verified TOTP row exists; SPA `sessionMfaRequiredAtLogin` still requires AAL2/trust in production | Require `auth.jwt()->>'aal' = 'aal2'` or `auth_session_trust_valid()` inside `workspace_session_allowed`; do not treat factor existence as a session |

### VULN-005 — High — AAL1 workspace after TOTP enrollment

`workspace_session_allowed()` is the RLS/RPC membership gate introduced to keep never-enrolled applicants out of workspace data. The first branch returns true whenever `auth.mfa_factors` has a verified TOTP for `auth.uid()`, **without checking JWT `aal`**. `current_membership()` uses that helper, so `current_org_id()`, `current_role()`, `is_internal()`, and policies keyed off them all open for an AAL1 access token.

The SPA does not match that rule. `sessionMfaRequiredAtLogin` returns true for every non-client role in production (employees and managers included). `ensureSessionMfa` then requires device-trust bind, AAL2, or a TOTP challenge. That is a UI/session policy only. PostgREST and RPC calls with the password-grant JWT never hit it.

**Attacker:** anyone who obtains a staff password after that user has enrolled TOTP (phishing, reuse, recovery-mail JWT).  
**Impact:** password-only read/write of that principal’s workspace surface (tasks, chats, materials metadata, people directory) including Super Admin org-wide reads. Finance/approvals/registration-decide still require `require_privileged_mfa()`.

**CVSS (estimate):** 7.1 (AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N) — stolen password, no second factor, data-plane compromise.

## 5. Potential vulnerabilities requiring verification

These were traced and **not** raised as new MEDIUM+:

- `workspace_session_allowed` enrollment-vs-challenge comment is explicit; still reported because production SPA policy requires AAL2 and RLS does not.
- Device-trust CORS regex matching `*-mementos*.vercel.app` plus `verify_jwt=false`: SameSite=Lax and in-function `getUser()` block cookie CSRF without a stolen JWT.
- Django DM `ChatMessageView.post` crashes on `conversation.project.members` after commit of text-only messages — availability bug, not a completed ACL bypass.
- Native `rpc_send_chat_message` still requires a project; DMs cannot send via that RPC. `messages_insert` still joins `projects`.
- `admin-user-ops` password reset uses `require_privileged_mfa` (device trust allowed) rather than `require_fresh_mfa`; the recovery link is emailed, not returned to the caller.
- Org-wide manager attendance inbox — previously classified as Batch 06 HR design.
- `rpc_post_general_expense` for any manager — MFA + `is_manager()`.
- Cron RPCs `rpc_process_task_recurrences` / `rpc_notify_overdue_tasks` — execute revoked from `authenticated` in the remediation migration.

## 6. Dependency vulnerability summary

`npm audit` in `frontend/` (this run):

| Advisory | Severity | In-app chain? |
| --- | --- | --- |
| react-router Link backslash / tab redirect / SSR `deserializeErrors` / ReDoS | high | No. SPA is not SSR; notification URLs are server-set |
| playwright SSL download / `@playwright/test` | high | Dev/CI only |
| vite / esbuild dev-server CORS | moderate | Local-dev |

No dependency finding is reported as a product vulnerability.

## 7. Authentication and authorization findings

**New:** VULN-005 — server workspace gate is enrollment, not session AAL2.

**Still open (previously reported, not duplicated):**

- Unauthenticated login lockout (email-only, 15 minutes)
- Unthrottled `AllowAny` registration
- Organization settings GET / `organizations` SELECT readable by clients
- `brand_members` INSERT self-service for managers
- Unscoped / mismatched attachment create (Django + native remnants)
- Materials HTTPS links without host allowlist
- Attachment `shared_with` emails on employee list payloads

**Confirmed still fixed / remediated on this commit:**

- VULN-001/002 cron RPCs: `REVOKE` from `authenticated`; `GRANT` `service_role` only
- VULN-003 `task_dependencies` SELECT requires `can_view_project` on both ends
- VULN-004 project-less calendar mutate/delete = organizer or SA/CEO (Django + RLS/RPC)
- `BrandDetailView` uses `project_detail_qs`
- `ProjectListView.post` is `transaction.atomic()`
- Employee calendar **create** is 403
- Demo Super Admin password is not in current `Login.tsx`
- MFA admin delete Edge Function remains disabled (403)

## 8. Brand-level data isolation findings

No new brand-isolation finding this run. Chat create/candidates are scoped with `brand_qs` / `can_view_brand` plus `chat_brand_people`. Direct-chat `direct_key` is org+participants (not brand); colliding DMs return `not_found` when the caller cannot read the existing row.

**Still open:** manager self-insert into other brands’ `brand_members`; attachment share/null-scope RPCs from earlier scans.

## 9. Remediation priority

1. **VULN-005 (new):** In `workspace_session_allowed`, remove the “verified TOTP factor exists” short-circuit. Allow workspace only when `auth_session_trust_valid()` or JWT `aal = aal2` with a live AMR window, matching `ensureSessionMfa`.
2. **Backlog:** lockout keyed by IP+email; throttle register; client-hide org contacts; drop `brand_members` self-insert; materials host allowlist / require project on upload.
3. Apply `20261214120000_security_scan_vuln_remediation.sql` on Singapore if not already applied (VULN-001..004).
4. Tighten Django DM message POST so `conversation.project` is not dereferenced (availability).
5. Pin `react-router` when a non-breaking fix is available; no product exploit chain today.

## 10. Limitations and unscanned areas

- No Semgrep, Gitleaks, or OSV-Scanner (binaries not present; packages not installed).
- No production PostgREST invocation (would require issuing a real user JWT).
- Live Singapore apply of `20261214120000` was not probed.
- Tests, local listeners, and prototype-only mocks were not scored as production vulns.
- No Slack posting tool was available in this run.

## 11. PoC notes

- **VULN-005:** Code-traced. A hosted PoC video is not feasible without authenticating to a live tenant and dumping workspace rows. Reproduce locally: enroll TOTP for a staff user, `signInWithPassword` (AAL1), call `select public.workspace_session_allowed()` / `GET /rest/v1/tasks` with that JWT. Expected today: `true` / 200. After the fix: `false` / empty.
