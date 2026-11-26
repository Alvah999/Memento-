# MEMENTOS V1 — Supabase production cutover pack

**Status:** preparation complete · **live cutover blocked pending one consolidated approval**  
**Baseline:** commit `e66772c` + subsequent Phase 5 / production-prep changes  
**Target:** React SPA + Seoul Supabase (`njblvebphfsahfhsupfo`) · `VITE_DATA_BACKEND=supabase`  
**Not in scope:** Django production release · paid Supabase branches · local Docker requirement

---

## 1. Read-only inventory (2026-11-26)

| Item | Finding |
|------|---------|
| Seoul migrations applied | `01`–`17` only |
| Seoul missing | `18` (`approvals_calendar_rpc`), `19` (`lifecycle_materials_parity`) |
| Seoul row counts | **all zero** (empty native schema — ready for cutover load) |
| Free project slots | **2/2 used** — Seoul + Singapore (`rtlmuclxvwdmoziwnzri`) |
| Singapore role | Legacy **Django ORM** tables with live-ish data |
| Singapore sample counts | users 6 · orgs 1 · memberships 6 · brands 5 · projects 3 · tasks 8 · approvals 3 · messages 3 · notifications 8 · attachments 4 · ledger 4 |
| Second Free staging slot | **Unavailable** without pausing Singapore |
| Security advisors (Seoul) | WARN: intentional SECURITY DEFINER RLS helpers executable by `authenticated` (required for RLS policy calls). Client RPCs correctly authenticated-only. |

**Staging strategy (free):** GitHub Actions `supabase-ci.yml` starts isolated local Supabase on ubuntu Docker runners, applies `01`–`19`, asserts grants/RLS. Never points at Seoul.

**Do not** use Seoul as an experimental test database. Schema apply of `18`/`19` to empty Seoul is a production migration step and requires approval below.

---

## 2. Account / password migration rule

| Source | Target |
|--------|--------|
| Django Argon2id hashes | **Not importable** into Supabase Auth |
| Strategy | Create Auth users (invite / admin create) → force password reset email → users set new passwords |
| Never | Export or transfer plaintext passwords · put `service_role` in the SPA |

---

## 3. Non-destructive preparation (safe now)

```powershell
# Local encrypted SQLite backup rehearsal (Phase 5 tooling)
cd c:\Users\Hp\mementos\Memento-\backend
python manage.py export_migration_bundle --out migration_artifacts/bundle.json
python manage.py encrypt_migration_backup --in migration_artifacts/bundle.json --out migration_artifacts/bundle.enc
# Restore rehearsal against disposable SQLite only — never Seoul
python manage.py restore_migration_backup --in migration_artifacts/bundle.enc --verify
```

Singapore read-only export (service role / dashboard SQL dump) for cutover source — take encrypted offsite copy before any write.

Frontend production env template: `frontend/.env.production.supabase.example`  
CI verification: `.github/workflows/supabase-ci.yml`

---

## 4. Exact release sequence (AFTER approval only)

### A. Schema on Seoul

```bash
# From repo root, linked to Seoul project (CLI), apply only missing migrations:
supabase db push
# Or MCP apply_migration for:
#   20261125_18_approvals_calendar_rpc
#   20261125_19_lifecycle_materials_parity
```

Verify:

```sql
select version, name from supabase_migrations.schema_migrations order by version;
-- expect 18 + 19 present
select to_regclass('public.file_blobs') is not null as has_file_blobs;
```

### B. Data load Singapore Django → Seoul native

1. Freeze Singapore writes (maintenance window).
2. Encrypted dump of Singapore + any Storage blobs.
3. Transform Django `domain_*` / `accounts_user` → Seoul tables via migration tooling / ETL (preserve UUIDs where possible).
4. Create Supabase Auth users for each active account; email password-reset links.
5. Reconcile counts: orgs, memberships, brands, projects, tasks, approvals, messages, notifications, attachments, ledger totals.
6. Spot-check file signed URLs and financial receivable/profit totals.

### C. Frontend deploy

Hosting: **Vercel Hobby only if commercial use is permitted under current Vercel terms for this org**; otherwise Cloudflare Pages / Netlify free static hosting (SPA).

Required production env (hosting dashboard — never commit secrets):

```
VITE_DATA_BACKEND=supabase
VITE_SUPABASE_URL=https://njblvebphfsahfhsupfo.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<Seoul anon/publishable>
```

Omit `VITE_API_BASE`. Omit service role. Confirm no `localhost` in built assets.

```bash
cd frontend && npm ci && npm run build
# Deploy dist/ via approved host; laptop may be powered off afterward.
```

### D. Cutover

1. Point DNS / hosting to new SPA build.
2. Smoke every module + every role (see §6).
3. Keep Singapore read-only for rollback window.

---

## 5. Rollback

| Layer | Action |
|-------|--------|
| Frontend | Redeploy previous Django-mode build (`VITE_DATA_BACKEND=django` + API base) |
| Schema | Do **not** drop Seoul casually; restore from pre-migration snapshot if taken |
| Data | Restore Singapore dump; re-enable Django API |
| Auth | Users keep Supabase Auth accounts; Django sessions remain on Singapore until wiped |

---

## 6. Acceptance checklist (must pass before claiming done)

- [ ] CI `Supabase CI` green (migrations 01–19 + grant asserts + frontend build)
- [ ] `npm run build` locally OK
- [ ] Auth: register gate, login, MFA enroll (privileged), password change
- [ ] Roles: super_admin, ceo, manager, employee, client portal
- [ ] Modules: dashboard, brands, projects, tasks/subtasks/checklist/comments, approvals, materials upload/dedup, chat+pin/read, notifications, calendar, Gantt, workload, reports CSV, finance (hidden nav), portal, settings
- [ ] RLS: cross-org denied; client materials isolation; private storage signed URLs only
- [ ] No Django `api()` calls succeed-or-fail path when `VITE_DATA_BACKEND=supabase`
- [ ] Laptop powered off: app still serves from CDN + Supabase

---

## 7. CONSOLIDATED APPROVAL GATE

**Do not proceed with any of the following until the product owner replies with explicit approval of this pack:**

1. Apply migrations `18` / `19` (or any DDL) to Seoul  
2. Transfer / upsert production data into Seoul  
3. Create Auth users / send reset emails for production accounts  
4. Push commits that trigger production hosting deploys with Supabase env  
5. Change live DNS / production hosting env to `VITE_DATA_BACKEND=supabase`  
6. Pause or wipe the Singapore Free project  

Reply: **APPROVE CUTOVER** (optionally note hosting choice: Vercel / Cloudflare Pages / Netlify) to execute the verified sequence above.
