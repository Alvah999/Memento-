# MEMENTOS V1 — Production live status

Updated: 2026-11-26 (cutover in progress)

## Backend (live)

| Item | Value |
|------|-------|
| Supabase project | Seoul `njblvebphfsahfhsupfo` |
| API URL | `https://njblvebphfsahfhsupfo.supabase.co` |
| Migrations | `01`–`19` applied (incl. `20261126_18_*`, `20261126_19_*`) |
| Data | Migrated from Singapore Django; finance totals 2 300 000 / 1 100 000 / 420 000 MNT |
| Auth | 6 users; force password reset (see `PASSWORD_RESET_CUTOVER.md`) |
| Storage | Private `materials` bucket present |
| Singapore rollback | **Preserved** (`rtlmuclxvwdmoziwnzri`) — not paused/wiped |

## Frontend hosting

| Item | Value |
|------|-------|
| Target | Cloudflare Pages Free |
| Build | `frontend/dist` with `VITE_DATA_BACKEND=supabase` |
| Status | **Awaiting Cloudflare API token / `wrangler login`** to publish |

## Rollback

1. Point hosting env back to Django mode (`VITE_DATA_BACKEND=django` + `VITE_API_BASE` to prior API) **or** redeploy previous Django SPA build.
2. Keep using Singapore Postgres (`rtlmuclxvwdmoziwnzri`) as source of truth for Django API.
3. Do not delete Seoul; leave as parallel until rollback window ends.
4. Encrypted Singapore snapshot: local `backend/migration_artifacts/singapore_snapshot.enc` (+ passphrase file, gitignored).

## Gate checklist

| Gate | Result |
|------|--------|
| 1–2 Isolated CI (migrations/RPC/RLS/Auth/Storage/build) | **PASS** (local Docker stack; migration versions uniqued) |
| 3 Encrypted Singapore backup | **PASS** |
| 4 Seoul migrations 18–19 | **PASS** |
| 5–6 Data + Auth migration + reconcile | **PASS** |
| 7 Private storage bucket + finance totals | **PASS** |
| 8–10 Cloudflare Pages deploy + traffic | **BLOCKED** — no `CLOUDFLARE_API_TOKEN` / wrangler auth |
| 11 Docs | This file + `PASSWORD_RESET_CUTOVER.md` |
