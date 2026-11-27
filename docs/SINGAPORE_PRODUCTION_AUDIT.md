# Singapore production audit (read-only)

**Audit date:** 2026-11-27 (Asia/Ulaanbaatar)  
**Project:** `memento-os` · `rtlmuclxvwdmoziwnzri` · `ap-southeast-1`  
**API:** `https://rtlmuclxvwdmoziwnzri.supabase.co`  
**Status:** `ACTIVE_HEALTHY` · Postgres 17  
**Decision:** Singapore is the **permanent primary production backend**. Seoul→Singapore migration plan is **cancelled**. Seoul left untouched.

## Verdict

Singapore still runs the **legacy Django ORM schema** (`accounts_user`, `domain_*`, `django_*`). It does **not** yet expose the native Supabase-first schema (`profiles`, `brands`, `rpc_*`) that `VITE_DATA_BACKEND=supabase` expects.

Flipping production to `VITE_DATA_BACKEND=supabase` **against Singapore today would break auth and all module reads**.

## Inventory (live counts)

| Asset | Count | Notes |
|-------|------:|-------|
| `accounts_user` | 6 | Argon2 password hashes; UUID PKs |
| `auth.users` | **0** | No GoTrue identities |
| Brands / projects / tasks | 5 / 3 / 8 | `domain_*` tables |
| Messages / attachments / ledger | 3 / 4 / 4 | Business data present |
| `storage.buckets` / objects | 0 / 0 | Files not in Supabase Storage |
| Edge Functions | 0 | None deployed |
| `rpc_%` functions | **0** | Frontend RPCs missing |
| Native tables (`brands`, `profiles`, …) | **absent** | |
| Applied Supabase migrations | Django dump + RLS lock-down only | Not `20261125_*` native chain |

### Applied remote migrations (Singapore)

1. `django_tables` + constraint batches + `django_migrations_log`
2. `lock_down_data_api`
3. `20261125_05_django_role_bypass_rls`

### Security advisors

- **41 tables** with RLS enabled and **no policies** (intentional Django lock-down: Data API blocked for anon/authenticated; Django role bypasses RLS).
- Safe for Django dual-run; **unsafe** for direct PostgREST/`supabase-js` access until native RLS + RPCs land.

## Auth reality

| User email | Active | Hash |
|------------|--------|------|
| admin@memento.mn | yes | argon2 |
| ceo@memento.mn | yes | argon2 |
| manager@memento.mn | yes | argon2 |
| nomin@memento.mn | yes | argon2 |
| baterdene@memento.mn | yes | argon2 |
| client@memento.mn | yes | argon2 |

Django `accounts_user.id` values are already UUIDs (compatible with `auth.users` / `profiles.id` if created with the **same** UUIDs).

**Password blocker:** GoTrue does not consume Django Argon2 hashes. Preserving login without plaintext requires either:

1. Forced password reset / known demo re-seed into Auth after backup, or  
2. A privileged Edge Function that verifies Argon2 then mints a session (service role stays server-side only).

## Comparison with Seoul (`njblvebphfsahfhsupfo`) — leave untouched

Seoul has the **native** schema (`20261125_01` … `20261126_19`) with matching brand UUIDs/names (same seed lineage). It is a parallel native prototype, **not** the production system of record.

| | Singapore (prod) | Seoul (untouched) |
|--|------------------|-------------------|
| Schema | Django `domain_*` | Native `brands` / `profiles` |
| Auth users | 0 | Present (native) |
| RPCs / Storage buckets | Missing | Present |
| Role | **Production SoR** | Archive / reference only |

## Genuine compatibility blockers (must clear before supabase cutover)

1. **Schema mismatch** — frontend queries `brands`, `projects`, `rpc_me`, etc.; Singapore only has `domain_*`.
2. **Empty `auth.users`** — `signInWithPassword` cannot succeed.
3. **Argon2 ≠ GoTrue** — passwords not portable without reset or bridge.
4. **No RLS policies for JWT roles** — even with views, PostgREST would see zero rows / deny.
5. **No RPCs** — `rpc_me`, registration, approvals, etc. absent.
6. **No Storage buckets** — attachment `file` paths are Django filesystem strings; need upload/migration plan.
7. **Cannot `db push` Seoul migrations blindly** — native DDL is additive (new table names), but must be ordered, backed up, and approved; never reset/drop `domain_*`.

## What is *not* blocked (safe now)

- Document Singapore as permanent prod; cancel Seoul cutover docs.
- Retarget `.env.example`, `supabase/config.toml`, MCP project_ref to Singapore.
- Author **non-destructive** dual-schema SQL (native tables *alongside* Django) for review.
- Encrypted backup runbook + dry-run verification checklist.
- Cloudflare Pages Free scaffolding (no secrets in repo).
- Keep Gatekeeper / V1 UI work on its PR; wire env to Singapore when cutover-ready.
- Continue Django dual-run for production until Phase B approval.

## Explicit non-actions this pass

- No `apply_migration` / DDL / DML on Singapore.
- No writes to Seoul.
- No production `VITE_DATA_BACKEND=supabase` flip.
- No service-role keys in frontend or git.
