# MEMENTO OS — Vulnerability Scan Report

**Scan time (PST):** 2026-12-12T01:29:40-08:00  
**Commit:** `e86f837be612495aa95300dd104308a9da8e6db8`  
**Run:** `bc-883daf57-37ac-470c-b9a2-f223130991db`  
**Mode:** Read-only audit. No application source was modified. No fixes were applied.

## 1. Executive summary

This scan reviewed the Django API (production default `VITE_DATA_BACKEND=django`), the native Supabase RLS/RPC stack (migrations through 85), SPA auth/materials/reports, and Edge Functions.

**New validated finding:** 1 HIGH — Django `POST /api/v1/projects/` writes `Project` + `ProjectMember` before the brand-roster eligibility check. The HTTP response is 403, but the ACL row persists, so a Brand B–only employee can read Brand A project metadata and download Brand A materials.

**Previously tracked findings** were not re-reported. Several older Supabase holes appear closed by migrations 38–85; several Django/SPA issues remain open in memory.

## 2. Scan coverage

| Area | Coverage |
|---|---|
| Django routes (`backend/apps/domain/api.py`, `accounts/views.py`) | AuthZ on projects, members, tasks, attachments, chats, finance, reports, people, settings, portal, backup, registration |
| Access helpers (`access.py`) | Role matrix, MFA fail-closed, brand/project querysets |
| Settings / CORS / CSRF | Allowlist, cookie flags, DEBUG defaults |
| Supabase migrations 01–85 | RLS, GRANTs, SECURITY DEFINER RPCs, storage |
| Edge Functions | `admin-user-ops`, `admin-notify`, `registration-decide`, `mfa-admin-delete-factor` |
| Frontend | Login, Files/Portal HTTPS links, MFA QR, reports editor |
| Dependencies | `npm audit` on `frontend/` |

## 3. Tools executed and results

| Tool | Result |
|---|---|
| Manual code tracing | Primary method |
| Django `APIClient` PoC | `POC_OK True` — `/opt/cursor/artifacts/poc_project_create_eligibility.log` |
| `npm audit` (frontend) | 1 high `react-router` (open redirect / SSR deserialize family), 1 high `vite` (dev `.map` path traversal), 1 moderate `esbuild` (dev server). No in-app SPA chain: this app is not SSR; Vite/esbuild are local-dev. Not reported as product findings. |
| Semgrep | Not installed |
| Gitleaks | Not installed |
| OSV-Scanner | Not installed |
| ESLint security | ESLint binary not present |

## 4. Confirmed vulnerabilities (new this run)

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended Fix |
|---|---|---|---|---|---|
| VULN-001 | High | Project create persists brand-ineligible `ProjectMember` after HTTP 403 | `backend/apps/domain/api.py` | Writes at 393–405, check at 405, member-add checks first at 467–469; PoC `POC_OK True` | Call `_org_internal` + `_require_brand_eligible` **before** any insert; wrap create in `transaction.atomic()` |

### VULN-001 — HIGH — Project create check-after-write bypasses brand roster

**Description.** `ProjectListView.post` creates the `Project` and a `ProjectMember` row for `primary_manager_id`, then calls `_require_brand_eligible`. That helper 403s when the target is an employee not on the brand roster. `guard()` turns the exception into an HTTP 403. There is no `transaction.atomic()`, so Django autocommit leaves the rows in place.

**Impact.** A Brand A manager who is correctly blocked from `POST /projects/{id}/members/` can still pull a Brand B–only employee onto a new Brand A project. That employee can then `GET` the project (name, description, brand) and download Brand A materials via `_visible_attachment` / `can_detail_project`.

**Attack path.**

1. Attacker is an authenticated manager of Brand A (`project.create`).
2. Brand A has a `BrandMember` roster that does not include Employee B (Brand B only).
3. `POST /api/v1/projects/` with `brand_id=BrandA` and `primary_manager_id=EmployeeB`.
4. Response is 403; `Project` + `ProjectMember` remain.
5. Employee B `GET /api/v1/projects/{id}/` → 200 and can download Brand A attachments.

**PoC.** Django `APIClient` TestCase against a throwaway test database (non-destructive). Log: `poc_project_create_eligibility.log`. Video not feasible (API-only; no production exploit).

**Remediation.** Resolve the manager with `_org_internal`, run `_require_brand_eligible` (and member-id checks) **before** `Project.objects.create`, and wrap the whole create path in `transaction.atomic()`. Match `rpc_create_project` (migration 84), which checks the roster before insert.

## 5. Potential vulnerabilities requiring verification

None that met the MEDIUM+ complete-chain bar beyond the item above. Candidates triaged and dropped:

- Unscoped `GET /directory/` employee email list — assignment-picker surface; similar to already-tracked workload PII.
- TipTap `body_html` — rendered through ProseMirror schema, not raw `innerHTML`.
- `npm audit` react-router / vite / esbuild — no production SSR or exposed Vite dev server in this path.
- `admin-user-ops` HTML interpolation of profile email — requires Super Admin + aal2 already.

## 6. Dependency vulnerability summary

Frontend `npm audit`: react-router (high advisory, no SSR chain here), vite (high, local-dev `.map`), esbuild (moderate, local-dev). Backend Python deps were not re-audited with OSV (tool missing). Do not treat these advisory IDs as in-app exploitable findings.

## 7. Authentication and authorization findings

**New:** VULN-001 (brand-roster ACL bypass on project create).

**Still open (already tracked — not re-reported):** unauthenticated login lockout; unthrottled registration; Django `OrganizationSettingsView` GET has no role gate; `AttachmentLinkView` mismatched `brand_id`; unscoped materials create; materials HTTPS rendered as trusted navigation.

**Closed or hardened since prior reports (context only):** Brand detail now uses `project_detail_qs` (sibling leak); Login.tsx no longer ships a demo password; `rpc_post_ledger` requires `can_view_project` + MFA; `rpc_registration_decide` requires Super Admin MFA; `project_members` insert is brand-gated and non-client; `rpc_create_brand` is SA/CEO; `projects_insert` is RPC-only; `tasks_insert` has brand/assign gates; Django calendar create requires `calendar.update`.

## 8. Brand-level data isolation findings

VULN-001 is a brand-isolation failure on the **production Django** path: roster denial on member-add is real, but project-create still plants a `ProjectMember` across brands.

Supabase `rpc_create_project` (migration 84) checks employee roster **before** insert, so this specific check-after-write bug is Django-only.

Older Supabase brand issues (self-insert `brand_members`, share/delete attachment, null/mismatched materials) remain in memory if still present in latest RPC bodies; they were not re-opened as new IDs.

## 9. Remediation priority

1. **Fix VULN-001 now** — eligibility + `_org_internal` before write; `transaction.atomic()` on project create.
2. Apply the same order-of-checks to any other Django create path that writes ACL then validates (review brand create `primary_manager_id`).
3. Keep Django attachment `brand_id` forced to `project.brand` (already-tracked mismatch).
4. Rate-limit registration and stop unauthenticated lockout of arbitrary accounts (already-tracked).
5. Allowlist hosts for materials HTTPS links in Files/Portal (already-tracked phishing).

**Do not implement these fixes until explicitly approved.**

## 10. Limitations and unscanned areas

- Semgrep, Gitleaks, and OSV-Scanner were not installed; they were not run.
- No production or staging credentials were used; Django PoC used an isolated test database.
- Live Vercel/WAF behavior was not re-probed this run.
- Native Supabase production (`VITE_DATA_BACKEND=supabase`) is not the SPA default; RLS was still reviewed because dual-run exists.
- Previously reported findings were de-duplicated via automation memory and were not re-filed.
