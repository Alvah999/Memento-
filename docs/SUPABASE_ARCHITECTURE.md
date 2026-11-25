# MEMENTO OS — Target architecture (Supabase-first)

## Components

1. **SPA (Vercel)** — existing React UI; `@supabase/supabase-js` + optional Django bridge.
2. **Supabase Auth** — email verification, recovery, MFA/TOTP, sessions.
3. **Postgres (Seoul)** — domain schema, RLS, RPCs, `pg_cron`.
4. **Storage** — private buckets `materials`, `backups`; signed download URLs.
5. **Realtime** — `messages`, `notifications` channels filtered by RLS.
6. **Edge Functions (Seoul)** — privileged: registration decide, report export, MFA gate, backup.
7. **Django (transition)** — remains authoritative API until module flags flip.

## Trust boundaries

```
[Browser] --anon key--> [Supabase API]
                         | RLS uses auth.uid()
                         | service_role only on Edge/server
[Browser] --cookies--> [Django] --pooler--> [Postgres]   # transition only
```

## Organization isolation

Every business row carries `organization_id` (directly or via parent project/brand).  
RLS policies join through `public.current_membership()` SECURITY DEFINER helper that returns the caller’s active membership — **never** a client-supplied org id.

## Privileged MFA

RPCs for finance mutation, registration decision, org settings, backups, and audit export call `public.require_privileged_mfa()` which fails unless JWT authentication assurance meets project policy for `super_admin` / `ceo`.

## Deployment topology

| Service | Region |
|---------|--------|
| Supabase project `memento-os-seoul` | `ap-northeast-2` |
| Vercel SPA | Global CDN |
| Vercel / Edge Functions (if used) | Prefer `icn1` (Seoul) |
| Legacy Django API | Existing `sin1` until retired |

## Observability & backup

- Supabase Observability: connections, auth errors, storage.
- Nightly `pg_dump` / PITR per plan; document restore in README.
- App `audit_logs` for user-visible security events.
