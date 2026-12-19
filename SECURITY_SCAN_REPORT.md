# MEMENTO OS — Vulnerability Scan Report

| Field | Value |
| --- | --- |
| Repository | `Alvah999/Memento-` |
| Scanned application commit | `7f64616be91526353ccf38f57bab7e214a461386` |
| Report commit parent | `31a11ff` (docs-only overlay on the same application tree) |
| Run | `bc-ed4826f9-f176-43ab-a8c6-e57d3b51d1f3` |
| Scan time (PT) | `2026-12-19T01:45:00-08:00` |
| Mode | Read-only audit. No application-source fixes. |

## 1. Executive summary

This cron scan re-traced Django APIs, native Supabase RLS/RPCs (including migrations through `20261214120000`), Edge Functions, and the production SPA auth/admin surfaces at the same application commit as the 15–18 Dec scans.

**2 NEW confirmed findings** (1 HIGH, 1 MEDIUM). Prior memory items 1–35 were not re-reported.

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended fix |
| --- | --- | --- | --- | --- | --- |
| VULN-036 | High | Super Admin can suspend or deactivate any non-self member without MFA step-up | `supabase/migrations/20261214090000_auth_approve_first_device_trust.sql` | Latest `rpc_admin_set_membership` calls only `admin_require_super()`; `require_fresh_mfa` runs solely on role change / privileged reactivate. Admin Console Suspend uses this RPC directly. Combined with `workspace_session_allowed` AAL1 (#33) or a 7-day device-trust session, a stolen Super Admin password locks out staff and revokes their device trust. | Require `admin_require_super_mfa()` / `require_fresh_mfa(600)` for every status mutation (suspend, restore, deactivate), not only role changes. Point the Suspend button at `rpc_admin_save_workspace_member`. |
| VULN-037 | Medium | `rpc_admin_table_delete` lost its MFA gate on recreate | `supabase/migrations/20261210144726_workspace_navigation_trash_and_search.sql` | Migration 58 rewrote this RPC to `admin_require_super_mfa()`. The later recreate uses bare `admin_require_super()`. `holidays_select` is org-wide, so an AAL1 Super Admin can list holiday UUIDs via PostgREST and delete them. The same RPC can delete any org notification given a UUID. | Restore `perform public.admin_require_super_mfa();` (or `require_privileged_mfa` + super role) inside `rpc_admin_table_delete`. |

Highest-leverage remaining open issues from earlier scans (not re-filed): `#33` workspace AAL1 after TOTP enrollment; `#9` `brand_members` manager self-insert; unscoped / mismatched materials; `#34`/`#35` org-wide staff emails.

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Frontend | `frontend/src` pages, auth, MFA, Admin Console, notifications, materials, reports |
| Django API | `backend/apps/domain/api.py`, `backend/apps/accounts/`, CORS/CSRF, backup CLI |
| Native Supabase | Migrations `20261125`–`20261214`, latest `CREATE OR REPLACE` bodies, GRANTs, RLS, storage |
| Edge Functions | `device-trust`, `admin-user-ops`, `admin-notify`, `mfa-admin-delete-factor`, `registration-decide` |
| CI / config | `.github/workflows`, Vercel examples, device-trust CORS |
| Dependencies | `npm audit --omit=dev` on `frontend/` |

## 3. Tools executed and results

| Tool | Result |
| --- | --- |
| Code-trace (Django + SQL + SPA + Edge) | Two new MEDIUM+ complete chains (VULN-036, VULN-037) |
| `npm audit --omit=dev` | 1 high (`react-router` open redirect / backslash `Link`) + 1 moderate (`react-router-dom`). No in-app chain: notification `Link` only accepts paths starting with `/` and not `//`; URLs are server-set. |
| Semgrep | Not installed |
| Gitleaks | Not installed |
| OSV-Scanner | Not installed |
| Live production exploit | Not performed (read-only) |

## 4. Confirmed vulnerabilities (NEW this run)

### VULN-036 — HIGH — MFA-less membership suspend/deactivate

`rpc_admin_set_membership` is SECURITY DEFINER and GRANTed to `authenticated`. After `admin_require_super()`, same-role `p_status` in `{suspended, deactivated}` skips `require_fresh_mfa`. Suspend also calls `auth_device_trust_revoke_user`. The Admin Console Suspend/Restore actions call this RPC directly; the drawer save path correctly uses `rpc_admin_save_workspace_member` (fresh MFA).

Migration 58 had forced `admin_require_super_mfa()` on this function. `20261214090000` recreated it with MFA only on privilege escalation.

**Attacker:** anyone with a Super Admin password after TOTP enrollment (AAL1 via known `#33`) or a bound 7-day device-trust session.

**Impact:** Org-wide staff lockout and device-trust revoke without defeating TOTP. Role promotion to `super_admin`/`ceo` still requires fresh MFA.

### VULN-037 — MEDIUM — MFA-less admin table delete

`rpc_admin_table_delete` allowlists `holidays` and `notifications`. Confirm string `DELETE` is required, but the only authz gate is `admin_require_super()`. Holidays are SELECT-able by any workspace session in the org (`holidays_select` + GRANT SELECT). Direct table DELETE is not granted; the DEFINER RPC is the write path.

**Impact:** Delete org holidays (attendance/KPI calendar) without MFA. Notifications of other users require a UUID (own rows are listable; others are recipient-scoped).

## 5. Potential vulnerabilities requiring verification

None at MEDIUM+ that lack a complete chain. React-router CVE-2025-68470 remains dependency-only unless an attacker-controlled `to` value is later wired into `Link`/`navigate`. GitHub Pages workflow exists; Pages enablement was not confirmed.

## 6. Dependency vulnerability summary

`frontend/` production audit: **high** `react-router` 6.0.0–7.18.2 (open redirect via backslash in `Link`/`useNavigate`); **moderate** `react-router-dom` via the same tree. No complete in-app exploit at this commit. Vite/esbuild issues appear only when `dev` dependencies are included.

## 7. Authentication and authorization findings

- Django login lockout and unthrottled register remain open (prior).
- Django CSRF/CORS remain exact-allowlist; login/register are AllowAny without CSRF (prior lockout/register findings).
- Native `workspace_session_allowed` still treats verified TOTP *existence* as sufficient for AAL1 workspace RLS (#33). That helper is what makes VULN-036/037 reachable with a password-only JWT.
- `rpc_admin_save_workspace_member`, `rpc_admin_revoke_workspace_sessions`, registration-decide, ledger, and `admin-user-ops` still require privileged or fresh MFA.
- Device-trust register requires `require_fresh_mfa(600)`; bind is same-user hash rotate.
- `mfa-admin-delete-factor` is disabled (403).
- Clients without TOTP fail `workspace_session_allowed()`, so many RLS policies keyed on `current_org_id()` fail closed for portal JWTs. Client Portal native data access was not live-tested.

## 8. Brand-level data isolation findings

No **new** cross-brand chains this run. Still open from memory (not re-filed): manager `brand_members` self-insert; materials share / null-scope / brand-id mismatch; project-less calendar create; `rpc_workload` org-wide emails; employee `profiles` SELECT. Confirmed still remediated: `rpc_post_ledger` + `can_view_project`; `rpc_create_brand` SA/CEO; cron recurrence/overdue `service_role`-only; `task_dependencies` `can_view_project`; Django `BrandDetailView` `project_detail_qs`; Django project-create `transaction.atomic`.

## 9. Remediation priority (five most important)

1. **VULN-036** — MFA-gate every `rpc_admin_set_membership` status write; stop calling it from the Suspend button.
2. **#33** — Remove the verified-TOTP-exists short-circuit in `workspace_session_allowed()` so AAL1 password grants cannot use workspace RLS/RPCs.
3. **#9** — Drop `(user_id = auth.uid() AND is_manager())` from `brand_members_insert`.
4. **Materials** — Require project/brand scope on create; force `brand_id = project.brand`; match Django ClientBrand on share.
5. **VULN-037** — Restore `admin_require_super_mfa()` on `rpc_admin_table_delete`.

## 10. Limitations and unscanned areas

- No live PostgREST/JWT against production Singapore.
- Production apply of post-`_85_` batches not probed (docs may lag).
- Semgrep, Gitleaks, and OSV-Scanner were not installed.
- Django tests were not executed in this environment (Django may be absent).
- `package-lock.json` at repo root is untracked noise and was not scanned as app source.

## Appendix — surfaces checked with no NEW MEDIUM+

Django chat/portal/comments/people/reports/backup/registration, CSRF/CORS allowlist, BrandDetailView `project_detail_qs`, ProjectListView.post atomic, DirectoryView (prior #35), OrganizationSettingsView GET (prior #23), AttachmentLinkView mismatch (prior #22), unscoped materials (prior), device-trust RPCs, chat participant RPCs, attendance/KPI/equipment, expense/budget, SA inheritance, storage materials/finance-evidence, trash MFA gates, password-reset Edge (`require_privileged_mfa`), TipTap reports (editor HTML, not `dangerouslySetInnerHTML` to other users), Login.tsx demo password still absent.
