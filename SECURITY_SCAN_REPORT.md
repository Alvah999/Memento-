# MEMENTO OS — At-rest vulnerability scan

**Repository:** `Alvah999/Memento-`  
**Commit:** `e86f837be612495aa95300dd104308a9da8e6db8`  
**Run:** `bc-a356c37a-4728-43a9-8703-f23bc5cd2303`  
**Scan time (Pacific):** `2026-12-13T01:06:00-08:00`  
**Mode:** read-only audit (no application source changes, no production exploits)

## 1. Executive summary

This run scanned the same tree as the 2026-12-12 at-rest scan (`e86f837`). **No new validated MEDIUM / HIGH / CRITICAL findings** were added. Previously flagged issues remain in scanner memory (28 records) and were not re-posted.

Re-trace of current code confirmed several previously reported gaps are still present on this commit, including Django project-create membership persistence after HTTP 403, Django `AttachmentLinkView` brand/project mismatch, unscoped materials create, unauthenticated login lockout, unthrottled registration, HTTPS materials links without a host allowlist, and native `brand_members` self-insert. Several later Supabase migrations (38–85) already closed other historical holes (ledger view-gate, registration MFA, `rpc_create_brand` executive-only, projects INSERT RPC-only, task-create brand gate).

Login UI no longer ships the seed-demo password. `BrandDetailView` still lists only `project_detail_qs` (sibling-project leak from the first scan looks fixed in current code; the memory record was not dismissed here).

## 2. Scan coverage

| Area | Coverage |
| --- | --- |
| Django REST (`backend/apps/domain/api.py`, accounts, access, CSRF/CORS) | Full pass of views, membership helpers, attachments, chats, calendar, finance, written reports, people, settings, portal |
| Native SQL (`supabase/migrations/` 01–85) | Latest REPLACE of high-risk RPCs/policies (ledger, brands, projects, tasks, reports, calendar, admin, storage, profiles) |
| Edge Functions (`admin-notify`, `admin-user-ops`, `registration-decide`, `mfa-admin-delete-factor`) | Auth gates and mailer path |
| Frontend SPA (auth, Files, Portal, Reports, Admin console, Supabase adapters) | Entry points, uploader projectId, materials `<a href>`, directory/people |
| Config | Django settings, CORS/CSRF allowlist, `frontend/vercel.json`, `.env.example` |
| CI / Pages | `.github/workflows/*` |
| Dependencies | `npm audit` on frontend (prod + full) |

## 3. Tools executed and results

| Tool | Installed | Result |
| --- | --- | --- |
| Manual SAST / call-graph review | yes | No **new** MEDIUM+ complete attack chains vs prior memory |
| `npm audit --prefix frontend` | yes | 2 high (`react-router` SSR deserialize / open-redirect / ReDoS) + 2 moderate (vite/esbuild **dev**). No in-app SSR; SPA is client-rendered. Notification URLs are server-set. **No product attack chain.** |
| `npm audit --prefix frontend --omit=dev` | yes | 1 high + 1 moderate (`react-router` / `react-router-dom`) |
| Semgrep | **not installed** | skipped (not installed; no packages added) |
| Gitleaks | **not installed** | skipped |
| OSV-Scanner | **not installed** | skipped |
| ESLint security plugin | **not installed** | skipped |
| Live production exploit | not run | read-only; no production writes |

## 4. Confirmed vulnerabilities (still present; previously reported)

These were re-traced on this commit. They are **not new** and were not re-filed.

| ID | Severity | Vulnerability | File / Line | Evidence | Recommended fix |
| --- | --- | --- | --- | --- | --- |
| PRIOR-028 | High | Project create inserts `Project` + `ProjectMember` then `_require_brand_eligible`; HTTP 403 does not roll back | `backend/apps/domain/api.py` | create at 393–405 then eligibility 405; member-add checks first at 467–469; no `atomic()` | Check eligibility before insert; wrap in `transaction.atomic()` |
| PRIOR-021 | High | `AttachmentLinkView` stores independent `brand_id` vs `project.brand` | `backend/apps/domain/api.py` | 1069–1074 vs upload path 1110–1113 | Force `brand=project.brand` when project is set |
| PRIOR-015 | High | Null project/brand attachment create reaches Super Admin/CEO Materials | `backend/apps/domain/api.py` | `_linked_project` 1221–1227; list unscoped for exec 1045–1051 | Require a project in `project_detail_qs` on create |
| PRIOR-009 | High | `brand_members` INSERT allows `user_id = auth.uid() AND is_manager()` | `supabase/migrations/20261127085000_24_mutation_policies_and_conversation_trigger.sql` | policy 13–19; no later DROP of this policy | Drop the self-insert disjunct |
| PRIOR-011 | High | `rpc_share_attachment` skips ClientBrand | last body still migration 19 | share RPC 541–554 | Match Django `wrong_client` |
| PRIOR-012 | High | `rpc_delete_attachment` is org-manager, not brand-scoped | last body still migration 19 | 558–575 | Require `can_read_attachment` / `can_manage_brand` |
| PRIOR-003 | Medium | Login lockout keyed only on email | `backend/apps/accounts/views.py`, `lockout.py` | 5 failures / 15 minutes, no IP | Key on IP+email; do not lock correct logins from other IPs |
| PRIOR-005 | Medium | Unthrottled `RegisterView` | `backend/apps/accounts/views.py` | AllowAny register; no DRF throttle classes | Anon rate limit + CAPTCHA |
| PRIOR-008 | Medium | Materials HTTPS links trusted as navigation | `frontend/src/pages/Files.tsx`, `Portal.tsx` | `createExternalLink` accepts any `https://`; Files opens `row.url` | Host allowlist or interstitial |
| PRIOR-020 | Medium | Organization settings GET has no role gate | `backend/apps/domain/api.py` | GET 2285–2307 vs PATCH 2310–2312 | Restrict GET contacts to INTERNAL / MANAGERS |

Additional previously filed items (native unscoped materials RPCs, calendar project-less events for roles with `calendar.update`, organizations SELECT for clients, `rpc_workload` org-wide people, Django primary_manager without `_org_internal`, attachment `shared_with` emails) were treated as already in memory and not re-opened.

## 5. Potential issues reviewed and not filed

| Topic | Why not filed |
| --- | --- |
| Unscoped written work reports in Super Admin/CEO inbox | Product design: migration 71 notifies exec-only; Django test `test_manager_cannot_see_unscoped_work_report_from_multi_brand_author` encodes manager isolation. Empty project on `/reports` is the personal work-report path, not a stealth channel. |
| Employee `profiles` SELECT (org staff emails) | Same class as directory; `rpc_workload` already tracks the extra HR fields (department / weekly_hours). |
| `tasks_insert` still omits `status=todo` / member assignee | Same bug as PRIOR tasks_insert finding; policy replaced in mig 85 but unconstrained status remains — already in memory. |
| `react-router` GHSA SSR / open-redirect | SPA is not SSR; `deserializeErrors` is not on this render path. |
| vite/esbuild moderate | Dev-server only. |
| GitHub Pages workflow | `has_pages` is false; repo is already public. |
| TipTap `body_html` | StarterKit does not execute script; no demonstrated stored XSS chain. |
| MFA QR `dangerouslySetInnerHTML` | Data URI from enroll, not attacker-controlled HTML. |

## 6. Dependency vulnerability summary

Frontend (`react-router-dom@6.28.1`, `vite@5.4.11`):

- **High:** `react-router` constructor injection in SSR hydration and open-redirect / ReDoS advisories. **Not exploitable here** (Vite SPA, no SSR).
- **Moderate:** `esbuild`/`vite` dev-server request spoofing. Local-dev only.

No backend Python audit ran (`pip-audit` / OSV not installed). Django stack was not modified this run.

## 7. Authentication and authorization findings

- Django anonymous login/register still skip DRF session auth; CSRF is enforced via `ensure_csrf` (improvement vs earliest scans). Lockout and unthrottled register remain.
- `require_privileged_mfa` on Django cookie sessions fail-closed for registration decide and employee-directory reports (parity with AAL2 RPCs).
- Native admin RPCs go through `admin_require_super()` (role + AAL2). `mfa-admin-delete-factor` is disabled (403).
- `PasswordChangeView` requires current password. Recovery is Supabase-only.
- CORS/CSRF remain an exact SPA allowlist; `memento-os.vercel.app` is blocklisted.

## 8. Brand-level data isolation findings

- `BrandDetailView` uses `project_detail_qs` (sibling campaigns not listed).
- Django member-add on existing projects checks `_require_brand_eligible` **before** insert; **create** still checks after insert (PRIOR-028).
- Native `rpc_create_project` / `rpc_create_task` / `tasks_insert` / `project_members_insert` now include brand-manage gates (migrations 81–85).
- `rpc_create_brand` is Super Admin/CEO only (migration 76). `brand_members` self-insert policy from migration 24 was **not** dropped.
- Native `rpc_create_external_link` (migration 19, never replaced) still stores caller `p_brand_id` without equality to `projects.brand_id`.

## 9. Remediation priority (five most important remaining fixes)

1. **Django `ProjectListView.post`:** call `_require_brand_eligible` (and `_org_internal`) **before** insert; wrap in `transaction.atomic()` so a 403 cannot leave a `ProjectMember` row.
2. **Drop `brand_members` self-insert** (`user_id = auth.uid() AND is_manager()`).
3. **Force attachment brand from project** on Django `AttachmentLinkView` and native `rpc_create_external_link`.
4. **Reject null project/brand** on attachment create (Django + `rpc_create_attachment` / `rpc_create_external_link`); require a project in the Materials UI.
5. **Login lockout + register throttle:** IP-aware lockout; DRF `AnonRateThrottle` (and CAPTCHA) on register.

Do not implement these until an operator approves fixes.

## 10. Limitations and unscanned areas

- No live PostgREST or production Django session was used.
- Semgrep, Gitleaks, OSV-Scanner, and ESLint security rules were not installed in this environment.
- Singapore production RLS live state was inferred from migration history, not `pg_policies` on the hosted database.
- Dependency findings without an in-app chain are documented but not filed as product vulnerabilities.
- Prior memory records were not dismissed even where later migrations likely closed them (`rpc_post_ledger` now has `can_view_project`; `rpc_create_brand` is executive-only; Django calendar create requires `calendar.update`).
