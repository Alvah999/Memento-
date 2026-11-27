# Database & Backend Migration Plan

> **2026-11-27:** Singapore is the permanent production SoR. The prior **Singapore → Seoul** production move is **cancelled**. Seoul remains untouched. See [`SINGAPORE_COMPATIBILITY_PLAN.md`](./SINGAPORE_COMPATIBILITY_PLAN.md).

## Source → target (updated)

| Layer | Current | Target (Singapore) |
|-------|---------|---------------------|
| API | Django DRF session (`memento-os-api`) | Supabase PostgREST + RPC + Edge Functions on `rtlmuclxvwdmoziwnzri` |
| DB | Singapore Django ORM tables (`domain_*`) | Native schema **alongside** Django (additive), then SPA cutover |
| Auth | Django sessions + CSRF | Supabase Auth (email, MFA/TOTP, recovery) |
| Files | Django media paths | Private Storage buckets + signed URLs |
| Realtime | Polling / request-response | Supabase Realtime on `messages`, `notifications` |

## Native SQL inventory (repo)

Versioned migrations `supabase/migrations/20261125_01` … `20261126_19` were developed against Seoul naming. They create **new** table names (`brands`, `profiles`, …) and can be applied to Singapore **additively** after backup + approval — they must not drop `domain_*`.

## Cutover steps

1. Encrypted Singapore backup ([`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md)).  
2. Keep `VITE_DATA_BACKEND=django` in production.  
3. Apply additive native migrations on Singapore (approval).  
4. ETL `domain_*` → native tables preserving UUIDs.  
5. Populate `auth.users` (password reset or demo re-seed — Argon2 not portable).  
6. Acceptance matrix (auth, RLS, RPC, Storage).  
7. Flip SPA to `supabase`; deploy Cloudflare Pages.  
8. Decommission Django only after signed approval.

## Rollback

- SPA: set `VITE_DATA_BACKEND=django` and redeploy.  
- DB: leave native tables; do not drop Django tables.  
- Do **not** fail over to Seoul.
