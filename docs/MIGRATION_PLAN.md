# Database & Backend Migration Plan

## Source → target

| Layer | Current | Target |
|-------|---------|--------|
| API | Django DRF session (`memento-os-api`) | Supabase PostgREST + RPC + Edge Functions |
| DB (prod transition) | Singapore Supabase used as Django Postgres | Seoul `memento-os-seoul` first-class |
| Auth | Django sessions + CSRF | Supabase Auth (email, MFA/TOTP, recovery) |
| Files | Django media | Private Storage buckets + signed URLs |
| Realtime | Polling / request-response | Supabase Realtime on `messages`, `notifications` |

## Already landed (Seoul)

Versioned migrations `supabase/migrations/20261125_01` … `_12`:

- Core ERD-aligned schema (`NUMERIC(18,2)` finance)
- SECURITY DEFINER helpers + RLS depth (Django access parity)
- Storage buckets + attachment ACL
- RPC stubs (`rpc_me`, `rpc_post_ledger`, `rpc_brand_contacts`)
- Mutation locks (no free-form project/brand update, task delete, overpay)

## Cutover steps

1. Keep `VITE_DATA_BACKEND=django` in production.
2. Seed Seoul with synthetic data only (`supabase/seed.sql`).
3. Flip modules one-by-one behind flags / service adapters.
4. Parity checklist per module (row counts, permissions, finance totals).
5. Freeze Django writes; redirect SPA to Supabase.
6. Decommission Django only after signed approval.

## Rollback

- SPA: set `VITE_DATA_BACKEND=django` and redeploy.
- DB: do not drop Singapore Django DB until Seoul verified.
- SQL: each migration documents DOWN intent; prefer forward-fix migrations in prod.

## Data validation (before prod switch)

- Organization / brand / project / task counts match
- Ledger totals (contract, received, receivable, expense, profit) match to the cent
- Membership roles and client shares intact
- Attachment object paths resolvable under Storage ACL
