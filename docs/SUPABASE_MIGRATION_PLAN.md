# MEMENTO OS — Supabase-First Migration Plan

**Status:** Superseded for production geography — see [`SINGAPORE_COMPATIBILITY_PLAN.md`](./SINGAPORE_COMPATIBILITY_PLAN.md).  
**Production SoR:** Singapore (`ap-southeast-1`) — `rtlmuclxvwdmoziwnzri`.  
**Cancelled:** Singapore → Seoul production migration. Seoul left untouched.  
**Frontend:** React + Vite UI preserved (Gatekeeper / V1).  
**Deploy:** Cloudflare Pages Free (target) + Django API dual-run until native cutover.

---

## Principles

1. **Do not remove Django** until each capability is verified on Supabase (Auth, RLS, RPC, Storage, Realtime).
2. **Dual-run:** frontend keeps Django as default (`VITE_DATA_BACKEND=django`); flip modules to `supabase` via env/feature flags.
3. **Never trust** client-supplied roles or organization IDs — resolve from `auth.uid()` + `memberships`.
4. **Never expose** service-role keys or DB passwords to the browser.
5. **Finance:** all money columns `NUMERIC(18,2)`; idempotent ledger writes; transactional RPCs.
6. **Brand filter:** load brands from DB by **UUID**; keep purple-and-white switcher UX.

---

## Current architecture (as-is)

| Layer | Today |
|-------|--------|
| SPA | Vite React (`frontend/`) on Vercel `memento-os-omega` |
| API | Django DRF session + CSRF (`backend/`) on Vercel `memento-os-api` |
| DB | Supabase Postgres (Singapore) via Django + `psycopg`; Data API locked down |
| Auth | Django `accounts_user` + session cookies |
| Files | Django `MEDIA` / Attachment model |
| Chat | REST poll every 4s |
| Cron / MFA / Realtime | Not implemented |

---

## Target architecture (to-be)

```
Browser (Vite SPA)
  ├─ @supabase/supabase-js (anon key only)
  │    ├─ Auth (email, MFA/TOTP, recovery)
  │    ├─ PostgREST + RLS
  │    ├─ RPC (approvals, finance, registration)
  │    ├─ Storage signed URLs
  │    └─ Realtime (chat, notifications)
  ├─ Edge Functions / Vercel Seoul (icn1) for privileged ops
  └─ (transition) Django API until module cutover

Supabase Seoul Postgres
  ├─ auth.users + public profiles / memberships
  ├─ domain tables + RLS
  ├─ private buckets: materials, backups
  └─ pg_cron jobs (digests, cleanup)
```

---

## Phase checklist

| Phase | Deliverable | Exit criteria |
|-------|-------------|---------------|
| 1 Analysis | This plan + migration matrix | Matrix reviewed |
| 2 Database | Versioned SQL in `supabase/migrations/` | Schema + RLS applied on Seoul |
| 3 Auth/security | Supabase Auth + MFA gates | Five roles, RLS, no anon leakage |
| 4 Frontend | Typed client + incremental swap | UI unchanged; modules flip per flag |
| 5 Services | Storage, Realtime, Edge, Cron | Chats/files/finance parity |
| 6 Testing | Role + RLS + finance + MFA suite | CI green |
| 7 Deploy | Dev/staging/prod + runbooks | Secrets in env only; backups tested |

---

## Rollback

1. Keep Django API + Singapore DB intact until cutover flag is off.
2. Each SQL migration is forward-only with companion `DOWN` notes in the file header.
3. If Seoul Auth fails: set `VITE_DATA_BACKEND=django` and redeploy SPA.
4. Data: ETL scripts dump Seoul → restore Singapore Django schema (or reverse).

---

## Environments

| Env | Supabase | Vercel | Notes |
|-----|----------|--------|-------|
| Development | Seoul free project / branch | Preview | Anon + local `.env` |
| Staging | Seoul branch DB | Preview alias | Seed + MFA optional |
| Production | Seoul primary | `memento-os-omega` + Edge `icn1` | MFA required for privileged roles |

---

## Related docs

- [Migration matrix](./SUPABASE_MIGRATION_MATRIX.md)
- [Architecture](./SUPABASE_ARCHITECTURE.md)
- [ERD (logical)](./SUPABASE_ERD.md)
- [API mapping](./SUPABASE_API_MAP.md)
- SQL: `supabase/migrations/`
- Client: `frontend/src/lib/supabase/`
