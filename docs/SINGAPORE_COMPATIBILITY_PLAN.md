# Singapore compatibility & cutover plan (non-destructive)

**Target:** Dec 5, 2026  
**SoR:** `rtlmuclxvwdmoziwnzri` (Singapore)  
**Frontend mode after cutover:** `VITE_DATA_BACKEND=supabase`  
**Constraint:** No data loss, no reset, no destructive drops, Seoul untouched, approval before live DDL.

## Strategy

Keep Django tables intact. Add the **native Supabase schema in parallel** (new names: `profiles`, `brands`, …), copy rows preserving UUIDs, populate Auth, apply RLS/RPCs, then flip the SPA. Django can keep reading `domain_*` during dual-run.

```
accounts_user / domain_*  ──ETL──►  auth.users + profiles / brands / …
        ▲                                    ▲
   Django API (dual-run)              supabase-js + RPCs
```

## Phase 0 — Backup (required before any DDL)

See [`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md).

Gate: encrypted dump verified restore-readable → owner ACK.

## Phase 1 — Additive native schema (approval required)

Apply repo migrations `supabase/migrations/20261125_01` … `_19` **only after** confirming they do not `DROP`/`TRUNCATE` Django tables (they create new relation names).

Order:

1. Extensions / enums / native tables  
2. Helpers + RLS policies  
3. RPC stubs → auth/register/approvals  
4. Storage buckets  
5. Hardening / anon revoke  

**Do not** run `django_tables` or Seoul-only seed resets.

## Phase 2 — Data copy (approval required)

Idempotent SQL (preserve PKs):

| Source | Target |
|--------|--------|
| `accounts_user` | `profiles` (+ Auth users with **same UUID**) |
| `domain_organization` | `organizations` |
| `domain_membership` | `memberships` |
| `domain_brand` … | `brands` … |
| `domain_project` / `domain_task` / … | `projects` / `tasks` / … |
| `domain_attachment` | `attachments` (`file` → `storage_path` placeholder) |

Brand UUIDs already match the Seoul native copy — use Singapore as source, not Seoul.

## Phase 3 — Auth identity

1. Create `auth.users` rows with **identical** UUIDs as `accounts_user.id` (Admin API / `auth.admin.createUser` with `id`).  
2. Password options (pick one, document choice):  
   - **A (preferred for demos):** set known demo passwords via Admin API after backup.  
   - **B:** email recovery / forced reset for all users.  
   - **C:** Edge Function Argon2 verify → session (service role only on Edge).  
3. Confirm `profiles.id = auth.users.id`.

## Phase 4 — Storage

1. Create buckets from `20261125_06`.  
2. Upload existing Django media into Storage; update `attachments.storage_path`.  
3. Until files land, links/kind=`link` rows remain readable.

## Phase 5 — Verify (acceptance)

- [ ] `signInWithPassword` for each role  
- [ ] `rpc_me` returns role + permissions  
- [ ] Brands / projects / tasks / messages / finance reads  
- [ ] RLS: client cannot see other brands’ data  
- [ ] Registration pending gate  
- [ ] Storage upload/download for manager  
- [ ] Realtime optional smoke on `messages`  
- [ ] No service-role in SPA bundle  

## Phase 6 — Deploy

1. Cloudflare Pages Free: build `frontend` with  
   `VITE_DATA_BACKEND=supabase`  
   `VITE_SUPABASE_URL=https://rtlmuclxvwdmoziwnzri.supabase.co`  
   `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable only>`  
2. Remove Seoul URLs from active env (Vercel/Cloudflare).  
3. Keep Django API available as rollback (`VITE_DATA_BACKEND=django`) until 48h stable.

## Rollback

1. SPA on Cloudflare Pages: set `VITE_DATA_BACKEND=django`, **`VITE_FORCE_API_BASE=1`**, and absolute **`VITE_API_BASE`** (Pages has no `/api` proxy; see `docs/CLOUDFLARE_PAGES.md`), then redeploy.  
2. DB: leave native tables in place (harmless); do **not** drop them without a new backup + approval.  
3. Auth: Django sessions unaffected if Django still points at Singapore pooler.

## Out of scope

- Migrating production traffic to Seoul  
- Deleting Singapore Django tables  
- Paid Supabase branching / paid Cloudflare  
