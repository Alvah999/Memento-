# Release readiness — MEMENTO OS (2026-11-25, Asia/Ulaanbaatar)

> **Update 2026-11-27:** Production SoR is **Singapore** `rtlmuclxvwdmoziwnzri`. Seoul production cutover is **cancelled**. Prefer [`SINGAPORE_PRODUCTION_AUDIT.md`](./SINGAPORE_PRODUCTION_AUDIT.md) + [`SINGAPORE_COMPATIBILITY_PLAN.md`](./SINGAPORE_COMPATIBILITY_PLAN.md) for current gates. Historical Seoul notes below are retained for reference only.

## Stack merge order (do not invert)

| Order | PR | Branch | Base | Status |
|------:|----|--------|------|--------|
| 1 | [#14](https://github.com/Alvah999/Memento-/pull/14) | `cursor/memento-module-bugfix-bf44` | `main` | APPROVED · CI green · MERGEABLE |
| 2 | [#15](https://github.com/Alvah999/Memento-/pull/15) | `cursor/memento-supabase-mutations-bf44` | `#14` head | APPROVED · CI green · MERGEABLE · stacked |
| 3 | This branch | `cursor/memento-staging-adapters-bf44` | `#15` head | In progress |

**Merge rule:** merge #14 → then #15 → then staging-adapters. Never merge #15 to `main` first.

## Security review (#15)

- Cursor Security Agent checks: **SUCCESS** (no outstanding findings on head `0d5541f`).
- Bugbot MFA findings: **resolved** on same head.
- Approval Agent: **APPROVED**.

## Environments

| Env | Supabase | Vercel | Data backend |
|-----|----------|--------|--------------|
| Local | optional | `npm run dev` | `django` default |
| Preview (current) | **none wired** | `memento-os` Preview | Django via `VITE_API_BASE` |
| Staging (needed) | **Seoul branch `staging` — not created** | Preview env scoped to staging branch | `VITE_DATA_BACKEND=supabase` **only after staging exists** |
| Production | `njblvebphfsahfhsupfo` Seoul | `memento-os` Production | Django until parity + human approval |

### Critical isolation rule

**Never** set Preview `VITE_SUPABASE_URL` / publishable key to Seoul production (`njblvebphfsahfhsupfo`). Preview must use a staging branch/project with empty or seed data only.

### Staging (paid branch withdrawn)

Supabase preview branches bill about **$0.01344 / hour**. That path is **not allowed** under the zero-infrastructure-cost constraint. Do not call `confirm_cost` or `create_branch`. Isolated staging is local Supabase, or a second Free-plan project only when an active-project slot is actually free. Seoul production (`njblvebphfsahfhsupfo`) stays as it is. See [Free-tier readiness](#free-tier-readiness).

## Verified tests (this cycle)

| Check | Result |
|-------|--------|
| #14 / #15 CI | All checks SUCCESS |
| #15 security | Clear |
| Frontend `npm run build` (staging-adapters) | Run in PR CI |
| Seoul authz (prior) | anon RPC EXECUTE false; RLS on |
| Preview SPA (Django) | HTTP 200 + security headers |
| Figma Master `WbwkPrFZRqB6aSXv9hFPb3` | Session created; **MCP Starter rate-limited** — frames not fetchable |

## Dual-run adapter matrix (frontend)

| Module | Django | Supabase dual-run |
|--------|--------|-------------------|
| Auth / me / register | yes | yes |
| Dashboard / Projects / Tasks lists | yes | yes |
| Approvals list + decide | yes | **yes** (`rpc_decide_approval`) |
| Materials download | yes | yes (signed URL) |
| Chats + Realtime | yes | yes |
| CRM / Directory | yes | yes |
| Finance summary + ledger post | yes | yes |
| Notifications | yes | yes |
| Portal | yes | yes |
| Settings org + MFA enroll | yes | **yes** (org update + TOTP) |
| Calendar feed + create event | yes | **yes** (`rpc_create_calendar_event`) |
| Reports tables | yes | **yes** (client aggregate; workload still Django) |
| Reports Edge xlsx/pdf | yes | **deferred** |
| Brands / People / Task mutations / Uploads | yes | **partial** — brands list/create, task create/start/submit, materials upload/link/share via migration `19` adapters; brand detail / people / task drawer GET still Django |
| Workload matrix | yes | **yes** (`rpc_workload`) — detail panel still Django-only |

Default remains **`VITE_DATA_BACKEND=django`**. See `docs/SUPABASE_PARITY.md`.

## Migrations pending on staging (not applied to Seoul prod in this pass)

- `20261125_18_approvals_calendar_rpc.sql` — approval decide RPC, calendar insert policy + create RPC, task guard bypass for lifecycle RPCs  
- `20261125_19_lifecycle_materials_parity.sql` — task/project lifecycle RPCs, file_blobs dedup, materials create/share, registration decide, search, notification summary, workload RPC, MNT integer ledger  
- Prior 01–17 already on Seoul; **do not apply 18/19 to Seoul** without explicit approval. Local: `npx supabase db reset` after Docker is available.

## PRD module smoke checklist (15)

Use Django Preview today; re-run after staging Supabase flag:

1. Login / Register gate  
2. Dashboard + brand switcher (All / BLUSH / MOGUL / MOGUL+ / VENTURA / VIRTU)  
3. Projects (table)  
4. Tasks  
5. Approvals approve / revision  
6. Materials  
7. Chats  
8. Calendar + event create  
9. CRM  
10. Finance payment/expense  
11. Reports  
12. People  
13. Settings (org + password + MFA in supabase)  
14. Notifications  
15. Client Portal isolation  

Roles to sample: Super Admin, CEO, Manager, Employee, Client.

## Outstanding blockers (need Amka)

1. **Staging without spend** — local Supabase, or name a second Free project that does not replace Seoul. Do not approve a paid branch.
2. **Figma exports** — MCP Starter rate limit blocks Master UI verification. A paid Figma plan is out of scope.
3. **Explicit approval** to merge #14/#15 (and later staging PR) to `main`.  
4. **Explicit approval** before any production migration, hosting move, or flipping production `VITE_DATA_BACKEND=supabase`.

## Deployment instructions (when unblocked)

1. Merge #14 then #15.  
2. Apply migrations 01–18 on local Supabase, or on a second Free project after confirming a free active slot. Do not create a paid branch and do not apply them to Seoul in this step.  
3. Seed that staging database with non-production demo users/brands.  
4. Vercel Preview env (example targets — values from staging dashboard only):

```
VITE_API_BASE=https://memento-os-api.vercel.app
VITE_DATA_BACKEND=django
VITE_SUPABASE_URL=<staging project URL>
VITE_SUPABASE_PUBLISHABLE_KEY=<staging publishable>
```

5. Smoke Django Preview → flip a dedicated preview git branch to `VITE_DATA_BACKEND=supabase` → full PRD matrix.  
6. Human sign-off → production migrations → production SPA deploy.

Nothing in this list may be purchased, upgraded, deployed, or migrated without a separate explicit approval.

## Free-tier readiness

Constraint: MEMENTO OS stays inside free-tier limits. No paid subscriptions, trials, Supabase branches, paid AI APIs, or new third-party services. Authentication, RLS, MFA gates, and role checks stay as they are. This pass did not purchase, upgrade, deploy, or migrate anything. Seoul production is unchanged.

Limits below are from Supabase pricing and billing docs, and from Vercel Terms of Service §4 (last updated 19 October 2026) plus the Hobby fair-use table. Recheck those pages before any hosting decision; the vendors change them without a release in this repo.

### What already fits

| Area | Current behavior |
|------|------------------|
| Data backend | SPA default remains `VITE_DATA_BACKEND=django`. Preview is not pointed at Seoul. |
| Auth | Session + CSRF on Django. Supabase Auth, RLS, and privileged MFA checks are unchanged. |
| Chat traffic | The chat screen no longer polls a hidden tab. A visible Django tab polls every 15s. Supabase mode uses Realtime and a 60s fallback. Read cursors update only when the newest message id changes. |
| Upload queue | The materials uploader skips a file already queued with the same name, size, and last-modified time. |
| SPA weight | The UI has no committed raster or video assets. The uploader dog is inline SVG and already sleeps when the queue is empty. |
| AI | No paid model API is wired in. |

### Hard limits that this product can hit

Supabase Free, per organization (quotas are summed across projects):

- 2 active projects. Paused projects do not count. A project with too little database activity over 7 days is paused. Resume is available for one year. Pausing cannot be turned off without a paid plan.
- 500 MB database per project, 1 GB file storage, 5 GB uncached egress and 5 GB cached egress, 50 MB max upload, 50,000 monthly active users.
- Realtime: 2 million messages / month and 200 peak connections.
- Edge Functions: 500,000 invocations / month.
- No automatic backups and no point-in-time recovery. Image transformations are not on Free. Branching is a paid add-on.

Vercel Hobby:

- Terms allow Hobby only for personal or non-commercial use. Vercel may disable a Hobby deployment with or without notice.
- MEMENTO OS is an agency workspace: client delivery, a finance ledger, and staff roles. That is commercial use. **Production on Hobby does not reliably satisfy the vendor’s terms**, even when bandwidth stays inside the fair-use numbers (about 100 GB Fast Data Transfer, 1,000,000 function invocations, 10 GB Fast Origin Transfer, 4 CPU-hours, 360 GB-hours memory).
- Fair use also excludes using the platform as a general file host. A materials library served from Vercel would violate that, independent of the commercial-use rule. Files already download through the API; they must not be moved onto the Vercel CDN.

### Functionality that cannot reliably stay on the free tier

1. **Commercial hosting on Vercel Hobby.** The live SPA (`memento-os-omega`) and API (`memento-os-api`) are already on Vercel. Leaving them there keeps a terms risk. Moving them is a hosting change and needs explicit approval. Until then, do not add projects, domains, or previews that increase Hobby use.
2. **Seoul staying awake.** A quiet week can pause the Free project. The app cannot prevent that on Free. Weekday agency use usually counts as activity; a holiday week may not. There is no free way to buy an always-on guarantee.
3. **A second cloud staging database.** Paid branches are disallowed. A second Free project is allowed only when the organization has a free active slot. The legacy Singapore project (`memento-os`) may already occupy that slot. Confirm the slot in the dashboard before creating anything. Do not pause or delete Seoul to free a slot.
4. **Source-file library.** Free storage is 1 GB and egress is 5 GB uncached for the whole organization. Creative originals (video, layered design files) will not fit. The app still accepts a 50 MB upload, which is the Free cap for one object and can consume the monthly egress in a handful of downloads. This needs a product rule (links to files the client already hosts, or a size budget), not a paid bucket.
5. **Durable backups on the API host.** `POST` backup (super admin only) runs Django `dumpdata` onto `BACKUP_ROOT`. On Vercel that disk is ephemeral, so the file can disappear on the next cold start. It is not a restoration path.
6. **Unpaginated lists.** `page()` returns the full queryset (`next` is always null). CRM brand detail is one request per brand. Finance loads every ledger row for the visible projects. That is acceptable for the demo seed and will burn database RAM (Free is 500 MB) and egress once the agency history grows. Real cursor pagination is not in this pass because it changes the API contract.
7. **Duplicate bytes are deduped locally only.** Django migration `0004_fileblob_attachment_blob` stores one `FileBlob` per organization and SHA-256. A second attachment reuses those bytes and keeps its own ACL. This migration has been tested on SQLite only. Do not apply it to Seoul or the production Django database without explicit approval. Supabase Free storage is still 1 GB.
8. **Recompressing client materials.** Automatically recompressing uploads would change deliverables. There is no in-repo raster or animation file that is worth compressing. Supabase image transformations are a paid feature, so do not turn them on.

### Free staging and hosting options (evaluate only)

Do not switch production while reading this.

| Option | Fits the constraint | Limit |
|--------|---------------------|--------|
| Local Supabase (`supabase start`) | Yes. Isolated staging with the repo migrations and `rls_smoke.sql`. | Runs on a machine you already have. Not a public URL. |
| Second Free Supabase project | Yes, only if an active slot is free. | Same pause, size, and egress caps. Never point Preview at Seoul. |
| Cloudflare Pages for the static SPA | Free plan allows commercial sites, with its own bandwidth cap. | Does not host the Django API. A move still needs approval. |
| Django on hardware you already operate | No new invoice. | You operate TLS, backups, and uptime. |
| Oracle Cloud Always Free (Ampere) | $0 VM quota, commercial use allowed by Oracle. | Account and capacity approval are Oracle’s, and the VM is not zero-ops. |
| Vercel Pro, Supabase Pro, PITR, image transforms, paid branches | No. | Out of policy until a later decision. |

### Manual backup and restore

Free Supabase has no PITR. Take backups by hand. Keep dumps out of git and off the Vercel filesystem.

1. From a trusted machine, `pg_dump` the database with the pooler URI. Prefer custom format (`-Fc`). Do not print the URI into logs or this repo.
2. Encrypt the dump with a passphrase stored in a password manager (for example `gpg -c`). Keep at least two copies in places you already control.
3. Record the dump time, git SHA, and project ref in the super-admin backup list only as a label. Do not store the dump itself in `backup_records.path` on Vercel.
4. Restore drill, quarterly, onto **local Supabase** or an empty second Free project: `pg_restore` into that database, then run `supabase/tests/rls_smoke.sql`. Confirm a staff user and a client user still see only their rows.
5. Restoring over Seoul production replaces live data. That is a migration and needs a separate explicit approval. Until then, Seoul is read-only for this procedure.

Auth and RLS are not relaxed to make dumps or restores easier. The service-role key stays off the browser. A dump contains personal data; treat it as production data.

### What to watch (no new vendor)

Once a week, in the Supabase dashboard for Seoul and the Vercel usage panel:

- Database size against 500 MB, storage against 1 GB, uncached egress against 5 GB.
- Realtime message count and peak connections.
- Edge invocations if report export is later enabled (still deferred).
- Hobby function invocations and Fast Origin Transfer, because chat and list polling land on the Django functions.

Stop feature work that adds storage or polling if any of those cross roughly 70% of the included quota. Do not attach a paid alert product. The in-app audit log remains the security trail; it is not a usage meter.

### Code change in the free-tier pass

`frontend/src/pages/Chats.tsx` pauses chat fetches while the tab is hidden and slows the visible poll. No schema, environment, or deployment change.

## Phase 2 — core functionality (2026-11-26)

Local only. `VITE_DATA_BACKEND` stays `django`. No production database change, deploy, paid branch, or Supabase cutover. Auth, RLS, and MFA were not weakened. The completed chat polling behavior is unchanged.

Project “completed” is stored as status `done`, then `archived=true`. That is the existing lifecycle. It was not renamed.

### Issues found and fixed

| Issue | Severity | Fix |
|-------|----------|-----|
| Login and registration skipped CSRF. DRF marks API views CSRF-exempt and does not check CSRF for anonymous requests. | P0 | `ensure_csrf()` on login and register, using the existing SPA CSRF checker. The SPA already sends `X-CSRFToken`. |
| Brand detail and `project_count` listed every project on a brand, including projects the employee is not a member of. | P0 | Both now use `project_detail_qs`. |
| A planned project with no open tasks could be completed, skipping `in_progress`. | P1 | `complete` requires `in_progress`, every top-level task `done`, and no pending approval. |
| Employees could send `status` and other fields on task PATCH. The server ignored them, so the transition did not happen, but it did not refuse. | P1 | Those fields now return 403. Description edits still work. Subtasks use the same start / submit / revision / approve path, and a parent cannot be submitted while a subtask is open. |
| Workload added a task’s hours once per day inside the same bucket, so month and overload totals were inflated. A person with `weekly_hours=0` could still show 0% in the employee report. | P1 | Hours are added once per task per bucket. Period totals use distinct tasks. Missing capacity or a zero-hour task is `Unknown` / `null`, not 0%. |
| Notification `unread` counted only the latest 50 rows. | P1 | Unread is a separate count. The list is still 50 rows. |
| No personal report. Employees could not open reports, and a manager report was not limited to the caller’s own work. | P1 | `GET /api/v1/reports/personal/` is limited to tasks assigned to the caller. Employees see only that report. Finance and other reports stay manager-only. |
| Identical uploads stored a new file every time. | P1 | Local `FileBlob` dedup, per organization. Download and delete still follow the attachment ACL. Deleting one attachment does not delete the blob while another attachment references it. Cross-organization hashes are not shared. |
| Session lifetime was Django’s implicit default. | P2 | Explicit 14-day idle session (`SESSION_SAVE_EVERY_REQUEST`). Logout still flushes the session. |

Registration approval, Argon2id, the 5-failure / 15-minute lockout, client isolation, protected downloads, finance integers (MNT, 0 decimal places), and archive rules (super admin or CEO, status `done`, receivable 0) were already correct and are now covered by regression tests.

### Files modified

- `backend/apps/accounts/views.py`
- `backend/config/settings.py`
- `backend/apps/domain/models.py`
- `backend/apps/domain/migrations/0004_fileblob_attachment_blob.py` (new, local)
- `backend/apps/domain/api.py`
- `backend/apps/domain/urls.py`
- `backend/apps/domain/workload.py`
- `backend/apps/domain/tests.py`
- `backend/apps/domain/test_workload.py`
- `frontend/src/App.tsx`
- `frontend/src/pages/Reports.tsx`
- `frontend/src/lib/supabase/modules.ts`
- `docs/RELEASE_READINESS.md`

Chat polling files were not edited again.

### Test results (this machine, SQLite, not Seoul)

`SUPABASE_DB_URL` and `DATABASE_URL` were set empty for these commands so Django used SQLite.

| Command | Result |
|---------|--------|
| `manage.py test apps.domain config` | **34 tests, OK** |
| `manage.py test config.test_origins` | **2 tests, OK** |
| `manage.py check` | No issues |
| `manage.py makemigrations --check --dry-run` | No changes |
| `npm run build` in `frontend/` (`tsc --noEmit` and Vite) | **OK** |

There is no frontend unit-test script. The SPA was not clicked through in a browser in this pass. API regression tests cover the staff, client, finance, chat, report, and file paths that changed.

### Local migration

Apply only on a local database:

`python manage.py migrate` with `SUPABASE_DB_URL` and `DATABASE_URL` unset.

Migration `0004` creates `FileBlob` and `Attachment.blob`. Do not run it against Seoul or the production Django database until there is a separate approval. Until then, production uploads keep the old one-file-per-upload behavior.

Storage math, visible to super admin and CEO on `GET /api/v1/settings/organization/` as `storage`: `physical_bytes` is what disk holds, `logical_bytes` counts every attachment. `free_tier_storage_bytes` is 1 GiB, the Supabase Free cap. Dedup does not raise that cap. Clients and employees do not receive the storage block.

### Remaining failures

None in the commands above.

`npm install` reported 4 existing dependency advisories (3 moderate, 1 high). They were not changed or suppressed.

### Unresolved blockers

- Vercel Hobby still cannot reliably host this commercial product (Terms §4). No hosting move was made.
- Supabase Free can pause Seoul after a quiet week. No always-on option without a paid plan.
- Paid Supabase branches stay disallowed. Staging is local Supabase or a free project slot.
- Migration `0004` and any production cutover still need explicit approval.
- Figma Master frames are still blocked on the Starter MCP limit.
- Lists are still unpaginated. That will pressure the 500 MB / 5 GB free quotas as history grows.
- Client deliverables are not recompressed. Supabase image transforms are a paid feature.

### Module readiness

| Module | Ready for local Django use | Not ready |
|--------|----------------------------|-----------|
| Auth, CSRF, lockout, registration, logout, session expiry | Yes, tested | Production hosting terms |
| Roles, brand and project scope, client isolation | Yes, tested | |
| Project lifecycle `planned → in_progress → done → archived` | Yes, tested | |
| Task lifecycle, revision, single pending approval, employee edit limit | Yes, tested | Subtasks have no separate buttons in the task drawer; the API path works |
| Materials, share, download, local dedup | Yes, tested on SQLite | `0004` not on production; 1 GB free storage |
| Chat and notifications | Yes, tested. Polling limits unchanged | |
| Finance (MNT, receivable, profit) | Yes. Sidebar entry kept | |
| Workload and calendar timezone | Yes. Asia/Ulaanbaatar via `TIME_ZONE` | |
| Reports, including personal | Yes, tested | Workload export in Supabase mode is still the Django placeholder |
| Client portal | Yes, tested against direct API calls | |

## Phase 4 — Supabase feature parity (2026-11-26)

Local implementation only. **Docker was not available** on this machine, so `supabase start` / live RLS execution did not run. SQL + dual-run adapters were still added for isolated local use. Seoul, production migrations, paid branches, commit, push, and deploy were not performed.

Authoritative matrix: `docs/SUPABASE_PARITY.md`.

### Delivered without live Supabase

- Migration `supabase/migrations/20261125_19_lifecycle_materials_parity.sql`
- Adapters `frontend/src/lib/supabase/mutations.ts` + `data.ts` routing
- Dual-run wiring: search, brands create, task create/start/submit, project actions, materials upload/link/share, registration decide, workload matrix, notification unread count
- Local env template `frontend/.env.supabase.local.example`
- Static grant checklist `supabase/tests/parity_rpc_smoke.sql`

### Genuine blocker

Install Docker Desktop (or another Docker Engine), then `npx supabase start` + `npx supabase db reset` before marking modules complete with live tests. Until then, modules that depend on migration `19` stay **implemented / unexecuted**.

### Test results (this machine)

| Check | Result |
|-------|--------|
| Docker / `supabase start` | **Blocked** — Docker not installed |
| Live Supabase RLS/RPC tests | **Not run** |
| `npm run build` | **OK** |
| `manage.py test apps.domain config` (SQLite) | **34 tests, OK** |
| Browser smoke Supabase mode | **Not run** (no local stack) |
| Default `VITE_DATA_BACKEND` | Still **django** |

## Phase 5 — Migration & restoration rehearsal (2026-11-26)

Baseline: local commit `e66772c`. Runbook: `docs/MIGRATION_RUNBOOK.md`.

### Delivered

- `.gitignore`: `supabase/.temp/`, `backend/migration_artifacts/`
- Django export → Supabase import plan (no password hashes): `export_migration_snapshot`
- Auth reset plan generator (force new passwords; no Argon2id import)
- Encrypted local SQLite backup / isolated restore: `backup_local_encrypted`, `restore_local_encrypted`
- Snapshot compare + restored-DB verify commands
- Dependency: `cryptography` (free) for Fernet backups

### Executed locally (real results)

| Step | Result |
|------|--------|
| `git check-ignore supabase/.temp` | Covered by `.gitignore` |
| `npx supabase start` | **Blocked** — `docker: command not found` |
| `seed_demo` + `export_migration_snapshot` | OK — relationships_ok; finance 2 300 000 / 1 100 000 / 420 000 MNT |
| Encrypted backup + restore digest | **Match** |
| Compare live export vs restored export | **compare_ok=True** |
| Apply SQL to local Supabase / RLS / Storage / MFA live | **Not run** (Docker) |
| Browser Supabase mode | **Not run** |
| Django `manage.py test` (domain + workload) | **34 OK** |
| Seoul / production / push | Untouched |

### Still blocked for Phase 5 completion

Install Docker Desktop, then continue the runbook from §2 (local Supabase) through §9–§11.

## Production release prep (2026-11-26) — Supabase cutover pack

Authoritative gate: `docs/PRODUCTION_CUTOVER.md`. **No Seoul DDL, data load, Auth invite, or production env flip until APPROVE CUTOVER.**

| Check | Result |
|-------|--------|
| Seoul migrations | `01`–`17` applied; **`18`/`19` missing**; row counts **0** |
| Free slots | **Full** (Seoul + Singapore Django legacy) — no empty Free staging project |
| Isolated verification | GitHub Actions `.github/workflows/supabase-ci.yml` (ubuntu Docker; never Seoul) |
| SPA Django deps in supabase mode | Closed for tasks/projects/brands/people/reports/workload conflicts (via `details.ts` + `data.ts`) |
| Remaining intentional Django-only | Settings backups; report xlsx/pdf binaries; workload cell detail panel; finance reverse/contract |
| `npm run build` | **OK** (this pass) |
| Live browser / RLS against Seoul | **Not run** (empty prod; awaiting approval) |
| Default local backend | Still **django** until production env set |

## Phase 3 — Mongolian minimal UI (2026-11-26)

Local only. Django remains the active backend (`VITE_DATA_BACKEND=django`). No commit, push, deploy, Seoul change, or paid service.

Design principle applied: **Илүү үйлдэл. Цөөн үг.** Terminology source: `docs/UI_MN_TERMINOLOGY.md` via `frontend/src/lib/mn.ts`.

### Implemented

| Area | Change |
|------|--------|
| Global dictionary | `mn` helper + status/role/priority/pay labels; API keys stay English |
| Sidebar | Mongolian nav; **Finance removed from sidebar only** (`/finance` route kept); Brands, Tasks, Calendar restored; Workload under Удирдлага |
| Dashboard / Brands / Projects / Tasks | Minimal Mongolian headings, actions, empties, toasts |
| Materials | Mongolian copy; Golden Retriever uploader labels (`Файл сонгох`, `Орлоо`) |
| Chat | Mongolian composer/empty; Phase 2 polling limits unchanged |
| Gantt / Calendar / Workload | Resource schedule + workload matrix MN labels; month/week labels no longer English locale fallback |
| Reports | Mongolian report kinds; Excel/PDF kept as abbreviations |
| Portal / Settings | Minimal MN; Audit → Аудит; developer/MFA prose stripped |
| Gatekeeper login | Role picker (`aria-pressed`), busy state, gate motion (respects `prefers-reduced-motion`) |
| Responsive / a11y | Mobile sidebar, auth hero hide, `:focus-visible`, search dropdown positioning, reduced-motion |

English left intentionally: brand names (VENTURA, …), file names/extensions, CRM, MFA, Excel/PDF, MEMENTO OS wordmark.

### Test results (this machine)

| Check | Result |
|-------|--------|
| `npm run build` (`tsc --noEmit` + Vite) | **OK** |
| `manage.py test apps.domain config` (SQLite; `SUPABASE_DB_URL`/`DATABASE_URL` empty) | **34 tests, OK** |
| `manage.py test config.test_origins` | **2 tests, OK** |
| `manage.py check` | No issues |
| Browser acceptance (Vite `:5173` + Django `:8000`, seeded SQLite) | Login Gatekeeper MN → Dashboard KPIs MN → Materials + dog uploader → Tasks (Хүснэгт/Самбар/Гантт) → Chat → Reports → Calendar/Workload toggle → Management nav shows CRM / Ачаалал / Тайлан / Тохиргоо **without Санхүү** |

Local migrate + `seed_demo` was required once on an empty SQLite DB before browser login (not applied to Seoul/production).

### Unchanged constraints

- Phase 2 CSRF, lifecycle, FileBlob dedup, chat polling, finance integer MNT rules preserved
- Free-tier / zero paid infra rules unchanged
- Seoul and production untouched; no auto commit/push/deploy
