# MEMENTOS V1 — Production live status

Updated: 2026-12-10

## Backend (live)

| Item | Value |
|------|-------|
| Supabase project | Singapore `rtlmuclxvwdmoziwnzri` (ap-southeast-1) — permanent system of record |
| API URL | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| Auth | GoTrue `v2.199.0` (health check HTTP 200) |
| Schema | Native Supabase migrations applied through `_85_` |
| Not yet applied | Batch-2 intake tables and the 13 batch-3 tables (migrations after `_85_`); `integration/master-system` is not deployed |
| Storage | Private `materials` bucket present |
| Seoul | `njblvebphfsahfhsupfo` — parallel copy, untouched; not the source of truth |

## Frontend hosting

| Item | Value |
|------|-------|
| Hosting | Vercel only |
| SPA project | `memento-os` — https://mementos-app.vercel.app |
| Admin project | `memento-os-api` (Django) — https://mementosadmin.vercel.app |
| Build | `frontend/dist` with `VITE_DATA_BACKEND=supabase` |
| Deployed bundle | `assets/index-CWTn-_y7.js` on both official domains |

## Rollback

1. Redeploy the previous Django SPA build (`VITE_DATA_BACKEND=django` + `VITE_API_BASE` to the prior API).
2. Keep Singapore Postgres (`rtlmuclxvwdmoziwnzri`) as the source of truth for both adapters.
3. Do not delete Seoul (`njblvebphfsahfhsupfo`); leave it as a parallel copy.
4. Encrypted Singapore snapshot: local `backend/migration_artifacts/singapore_snapshot.enc` (+ passphrase file, gitignored).

## Gate checklist

| Gate | Result |
|------|--------|
| 1–2 Isolated CI (migrations/RPC/RLS/Auth/Storage/build) | **PASS** (local Docker stack; migration versions uniqued) |
| 3 Encrypted Singapore backup | **PASS** |
| 4 Singapore native schema through `_85_` | **PASS** |
| 5–6 Data + Auth migration + reconcile | **PASS** |
| 7 Private storage bucket + finance totals | **PASS** |
| 8–10 Vercel SPA deploy + traffic | **PASS** (Cloudflare retired) |
| 11 Docs | This file + `PASSWORD_RESET_CUTOVER.md` |
| Batch 1–3 (`integration/master-system`) | **Local only** — not applied to Singapore, not deployed |
