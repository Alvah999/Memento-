# MEMENTOS — Migration & restoration rehearsal runbook (Phase 5)

Baseline commit: `e66772c`  
Default backend: **Django** (`VITE_DATA_BACKEND=django`)  
Scope: synthetic local data only. **Seoul production is never connected.**

---

## 0. Phase 4 verification (honest status)

Committed adapters in `e66772c` ≠ verified Supabase parity.

| Area | Status |
|------|--------|
| Dual-run SPA adapters + migration `19` SQL | Implemented / committed |
| Local Supabase apply (`01`–`19`) | **Not verified** — Docker missing |
| Live RLS / Auth / Storage tests | **Not verified** |
| Django regression | **34 tests OK** (this Phase 5 pass) |
| Frontend build | Not required for Phase 5 tooling; run if SPA changed |

Untested parity gaps remain as listed in `docs/SUPABASE_PARITY.md` (task drawer Django GET, people page, finance reverse/contract, report binaries, Auth lockout, password reset cutover).

---

## 1. Git hygiene

```powershell
# Ensure CLI temp metadata is ignored
git check-ignore -v supabase/.temp
# Expected: .gitignore: supabase/.temp/
```

Do not commit `supabase/.temp/` or `backend/migration_artifacts/`.

---

## 2. Local Supabase (blocked on this machine)

### Prerequisite

Install Docker Desktop (or Podman) and ensure `docker` is on `PATH`.

### Commands (when Docker is available)

```powershell
cd c:\Users\Hp\mementos\Memento-
npx supabase start
npx supabase db reset
npx supabase status
# Copy API URL + anon key into frontend/.env.local for isolated dual-run only
# Never use Seoul URL njblvebphfsahfhsupfo
```

### Actual result (2026-11-26)

```
DockerLifecycleInspectError: docker: command not found (podman also not found)
```

Therefore: migrations not applied to a live local Supabase; RLS/Auth/Storage browser tests against Supabase mode **not run**.

---

## 3. Synthetic Django source data

```powershell
cd backend
$env:SUPABASE_DB_URL=''; $env:DATABASE_URL=''
..\..\.venv\Scripts\python.exe manage.py migrate --noinput
..\..\.venv\Scripts\python.exe manage.py seed_demo
```

Uses free local SQLite only.

---

## 4. Export Django → Supabase import plan

```powershell
..\..\.venv\Scripts\python.exe manage.py export_migration_snapshot --label rehearsal-a
```

Artifacts (gitignored):

| File | Purpose |
|------|---------|
| `migration_artifacts/<label>/django_snapshot.json` | Domain + memberships + finance; **no password hashes** |
| `migration_artifacts/<label>/auth_reset_plan.json` | Forced password-reset strategy for Auth users |
| `migration_artifacts/<label>/supabase_import.sql` | Idempotent INSERT plan for local Supabase |
| `migration_artifacts/<label>/export_summary.json` | Counts, finance totals, relationship checks |

### Actual result (rehearsal-a)

| Metric | Value |
|--------|-------|
| users | 6 |
| organizations | 1 |
| memberships | 6 |
| brands | 5 |
| projects | 3 |
| tasks | 8 |
| approvals | 2 |
| conversations / messages | 3 / 3 |
| attachments | 2 (links; file_blobs 0 in seed) |
| ledger_entries | 4 |
| contract_amount | 2300000 MNT |
| received | 1100000 |
| expense | 420000 |
| receivable | 1200000 |
| profit | 680000 |
| relationships_ok | **True** |
| password_hashes_exported | **False** |

---

## 5. Account / password migration strategy (mandatory)

1. Preserve Django user UUIDs as `auth.users.id` / `profiles.id` when creating Auth users locally.
2. **Do not** import Argon2id hashes into Supabase Auth.
3. **Do not** export plaintext passwords.
4. Create Auth users with invite / recovery link or one-time random password.
5. Require password change (≥12 chars) before privileged work.
6. Map memberships/roles from snapshot after Auth users exist.
7. Then apply `supabase_import.sql` on **local** Supabase only.

Rollback for Auth: delete local Auth users created in the rehearsal project; never touch Seoul.

---

## 6. Encrypted local database backup

```powershell
..\..\.venv\Scripts\python.exe manage.py backup_local_encrypted --label rehearsal-a --passphrase "<LOCAL_PASSPHRASE>"
```

- Algorithm: Fernet + PBKDF2-HMAC-SHA256 (480k iterations)
- Passphrase is **not** stored in the repo
- Manifest records plain/cipher SHA-256

### Actual result

| Field | Value |
|-------|-------|
| cipher file | `migration_artifacts/rehearsal-a/db.sqlite3.memento.bak.enc` |
| plain_sha256 | `d06e2e5654f3c92ecb39362f8802f9921d8fe4df74c631e3409ffd75d26ed8cc` |
| live DB overwritten | **No** |

---

## 7. Restore into isolated database

```powershell
..\..\.venv\Scripts\python.exe manage.py restore_local_encrypted --label rehearsal-a --passphrase "<LOCAL_PASSPHRASE>"
# Writes migration_artifacts/rehearsal-a/restored.sqlite3 (refuses live DB path)
```

### Actual result

| Check | Result |
|-------|--------|
| Digest match | **True** |
| Isolated path | `restored.sqlite3` |
| Live `db.sqlite3` | Unchanged |

---

## 8. Compare record counts & finance

```powershell
..\..\.venv\Scripts\python.exe manage.py verify_restored_sqlite --db migration_artifacts/rehearsal-a/restored.sqlite3 --label rehearsal-b
..\..\.venv\Scripts\python.exe manage.py compare_migration_snapshots `
  --left migration_artifacts/rehearsal-a/django_snapshot.json `
  --right migration_artifacts/rehearsal-b/django_snapshot.json `
  --out migration_artifacts/rehearsal-a/compare_report.json
```

### Actual result

`compare_ok=True` — counts equal, finance totals equal, relationships_ok on both sides.

---

## 9. Supabase import + RLS rehearsal (pending Docker)

When local Supabase is up:

```powershell
# After Auth users exist with matching UUIDs:
npx supabase db execute --file backend/migration_artifacts/rehearsal-a/supabase_import.sql
# Then run:
#   supabase/tests/rls_smoke.sql
#   supabase/tests/parity_rpc_smoke.sql
# Browser: VITE_DATA_BACKEND=supabase against 127.0.0.1 only
```

**Not executed** in this pass (Docker blocker).

Materials dedup / private storage: SQL + adapters exist (`file_blobs`, `rpc_create_attachment`); live upload/concurrency tests require local Storage.

---

## 10. Repeatability & rollback

### Repeat export/backup

Safe to re-run `export_migration_snapshot` and `backup_local_encrypted` with a new `--label`.

### Rollback local Django

1. Keep the encrypted backup + passphrase offline.
2. Restore to an isolated file first and compare.
3. Only replace live local SQLite after compare_ok (manual copy); never automate overwrite of production.

### Rollback local Supabase

```powershell
npx supabase db reset   # destroys local data only
```

### Rollback production / Seoul

**Not authorized.** No production migration in Phase 5.

---

## 11. Browser acceptance

| Mode | Result |
|------|--------|
| Local Django | Prior Phase 3 smoke still applicable; default backend unchanged |
| Local Supabase | **Not run** — no Docker stack |

---

## 12. Unresolved blockers

1. **Docker Desktop / Engine not installed** — blocks `supabase start`, migration apply, RLS live tests, Storage tests, Supabase-mode browser smoke.
2. Live Auth user provisioning against local GoTrue not rehearsed.
3. Seed currently has link attachments only (`file_blobs=0`) — file dedup concurrency needs an explicit file-upload rehearsal after Docker.
4. Phase 4 functional gaps in SPA (drawer GET, people, finance reverse, report binaries) still open.

---

## 13. Free-tier / safety checklist

- [x] No Seoul connection
- [x] No paid staging branch
- [x] No production deploy / push / auto-commit
- [x] Synthetic data only
- [x] Django remains default backend
- [x] Password hashes not exported
- [ ] Local Supabase verification (blocked)
