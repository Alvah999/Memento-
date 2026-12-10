# MEMENTOS — Supabase feature parity (Phase 4)

Date: 2026-11-26 (Asia/Ulaanbaatar).  
Default backend remains **`VITE_DATA_BACKEND=django`**. Seoul production is untouched. No paid branches.

> **Status 2026-12-10:** Supabase Singapore (`rtlmuclxvwdmoziwnzri`) is the permanent
> system of record and the only live backend; Django remains a local/admin fallback.
> The "01–19" numbering below refers to the original parity batch — the repository now
> holds 95 migrations. Batch-2/3 migrations stay local-only until explicitly approved
> for Singapore.

## Blocker — local runtime

| Requirement | This machine |
|-------------|--------------|
| Docker Desktop / Engine | **Unavailable** (`docker` not on PATH) |
| Supabase CLI | Available via `npx supabase` **3.4.0** only |
| `supabase start` | **Blocked** without Docker |
| Seoul / paid cloud branch | **Not used** (policy) |

Parity SQL + dual-run adapters were implemented for local apply when Docker is available:

```bash
npx supabase start
npx supabase db reset   # applies supabase/migrations/* + seed.sql
cp frontend/.env.supabase.local.example frontend/.env.local
# paste local anon key from `npx supabase status`
npm run dev             # still default django unless .env.local sets supabase
```

## Auth differences (must read before any cutover)

| Topic | Django | Supabase |
|-------|--------|----------|
| Password hash | Argon2id (`User.set_password`) | Supabase Auth (bcrypt-family) |
| Hash import | — | **Never** import Django Argon2id hashes as-is; users must set a new password (invite / reset) |
| Plaintext | Never exported | Never exported |
| Lockout | 5 failures / 15 min (`LoginAttempt`) | Table exists; Auth path **not** wired to the same lockout |
| Session | Cookie + CSRF, 14-day idle | JWT + refresh; MFA AAL2 for privileged finance/approvals |
| Registration | Pending membership until approve | Auth user + `registration_requests`; approve via `rpc_registration_decide` |

## Module parity matrix

Legend: **Done** = adapter + SQL/RLS present (local apply pending). **Partial** = read or subset only. **Gap** = still Django-only or deferred.

| Module | Django operation | Supabase equivalent | Status | Security |
|--------|------------------|---------------------|--------|----------|
| Auth login/logout/me | `/auth/*` | `signInWithPassword` + `rpc_me` | Done | JWT; no service role in SPA |
| Register | `/auth/register/` | `signUp` + trigger + `rpc_submit_registration` | Partial | Gate via `rpc_registration_status` |
| Registration decide | Settings approve/reject | `rpc_registration_decide` + Settings UI | Done (SQL+UI) | super_admin only |
| Dashboard | `/dashboard/summary/` | Client aggregate | Partial | RLS lists |
| Brands list/create | `/brands/` | `brands` select + insert | Done | Manager insert RLS |
| Brand detail | `/brands/:id/` | `supabaseGetBrandDetail` | Done | Contacts via RPC when restricted |
| Projects list | `/projects/` | `supabaseListProjects` | Done | `can_view_project` |
| Project start/complete/archive | `/projects/:id/{action}/` | `rpc_project_*` | Done | Phase 2 rules in SQL |
| Project create / members | POST project / members | `supabaseCreateProject` / `supabaseAddProjectMember` | Done | Manager RLS |
| Tasks list/create | `/tasks/` | list + `rpc_create_task` | Done | Manager create |
| Task start / submit | start, submit-review | `rpc_task_start`, `rpc_task_submit_review` | Done | Checklist/subtask/one-pending |
| Task detail/checklist/comments | drawer | `supabaseGetTaskDetail` + checklist/comment writes | Done | RLS policies |
| Approvals | list + decide | list + `rpc_decide_approval` | Done | MFA for privileged |
| Materials list/download | list + download | list + signed URL | Done | `can_read_attachment` |
| Materials upload/dedup | FileBlob SHA-256 | `file_blobs` + `rpc_create_attachment` + storage | Done | Org-scoped hash; no cross-org |
| Materials link/share | link + share | `rpc_create_external_link`, `rpc_share_attachment` | Done | Manager share |
| Chat | list/send/read + poll | tables + Realtime + 60s poll | Done | Project ACL; archived read-only |
| Notifications | list + unread count | `rpc_notification_summary` | Done | Recipient-scoped; full unread count |
| Calendar | feed + create | feed + `rpc_create_calendar_event` | Done | Internal only |
| Workload matrix | `/workload/` | `rpc_workload` | Done | Hours once/task/bucket; Unknown capacity |
| Workload detail | `/workload/detail/` | — | Gap | Supabase UI skips detail |
| Reports tables | `/reports/:kind/` | `supabaseReportTable` (+ workload) | Done | CSV client export in supabase mode |
| Reports xlsx/pdf | download | CSV only in supabase | Partial | Binary Edge deferred (free) |
| Finance summary/post | summary + ledger | aggregate + `rpc_post_ledger` | Done | Whole MNT; MFA; no overpay |
| Finance reverse/contract | reverse / contract | — | Gap | Not in current Finance UI |
| Portal | summary/feedback/download | adapters | Done | Client isolation RLS |
| Settings org | GET/PATCH | org row | Partial | CEO/super_admin |
| Settings MFA | — | `mfa.ts` | Done | AAL2 privileged ops |
| Search | `/search/` | `rpc_search` | Done | Internal |
| People directory page | `/people/` | `supabaseListPeople` | Done | Teams + workload % |

## Business rules encoded in migration `20261125_19_*`

- Project complete: must be `in_progress`, all top-level tasks `done`, no pending approvals; stored status `done`.
- Archive: super_admin/ceo, status `done`, receivable 0.
- Task submit: checklists + subtasks done; one pending approval (unique index + conflict).
- Revision reason required (existing `rpc_decide_approval`).
- Workload: estimated hours counted once per task per due-date bucket; `weekly_hours <= 0` → null percent (Unknown).
- Materials: org unique `(organization_id, content_sha256)`; delete attachment archives row; blob FK `ON DELETE RESTRICT`.
- Ledger: reject non-integer amounts; `trunc` to whole MNT.
- Free storage soft cap check at 1 GiB physical blobs per org on new blob insert.

## Frontend dual-run wiring

- `frontend/src/lib/data.ts` — shared API for pages
- `frontend/src/lib/supabase/mutations.ts` — new mutation adapters
- Uploader: `uploadApi.ts` branches on `dataBackend()`
- Pages updated: App search, Tasks create/start/submit, Projects actions, Brands list/create, Files link/share, Settings registration, WorkloadMatrix

Phase 3 Mongolian UI unchanged. Finance remains out of the sidebar.

## Actual test results (this pass)

| Check | Result |
|-------|--------|
| Docker / `supabase start` | **Blocked** — Docker not installed |
| Apply migrations locally | **Not run** (no local DB) |
| Supabase RLS / RPC live tests | **Not run** |
| Static SQL grant checklist | Added `supabase/tests/parity_rpc_smoke.sql` (unexecuted) |
| Django `manage.py test apps.domain config` | **34 tests, OK** (SQLite; Seoul untouched) |
| `npm run build` | **OK** (`tsc --noEmit` + Vite) |
| Browser smoke (Supabase mode) | **Not run** — no local stack |
| Browser smoke (Django mode) | Prior Phase 3 smoke still valid; default backend unchanged |

## Remaining differences

1. Workload cell detail panel still skipped in supabase mode; finance reverse/contract RPCs not exposed in UI.
2. Report xlsx/pdf Edge binaries deferred — CSV client export used in supabase mode.
3. Failed-login lockout parity with Supabase Auth.
4. Password migration requires reset flow — no Argon2id import.
5. Seoul still missing migrations `18`/`19` — apply only after `docs/PRODUCTION_CUTOVER.md` approval. CI applies them on isolated GitHub runners.

## Migration prerequisites (local)

1. Install Docker Desktop.
2. `npx supabase start` then `npx supabase db reset`.
3. Confirm all migrations apply cleanly (`supabase db reset`).
4. Seed synthetic users; create Auth users with **new** passwords (not Django hashes).
5. Copy `.env.supabase.local.example` → `.env.local` with local URL + anon key only.
6. Never set Vite keys to Seoul `njblvebphfsahfhsupfo`.

## Free-tier limitations

- 1 GiB storage soft-checked in `rpc_create_attachment`.
- Unbounded list queries still pressure Free DB/egress — pagination still outstanding.
- No paid Realtime / storage / branch products introduced.
- Report Edge xlsx/pdf remains deferred.
