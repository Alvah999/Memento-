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

## Project / brand scoping (Django parity)

`public.can_view_project(id)` mirrors Django `project_detail_qs`:

| Role | Visible projects |
|------|------------------|
| `super_admin`, `ceo` | All in org |
| `manager` | Brands they primary-manage or belong to, plus projects they are members of |
| `employee` | `project_members` only |
| `client` | None via this helper (client portal uses shares / client_brands) |

Tasks, chats, ledger SELECT, and `rpc_post_ledger` all require `can_view_project`. Clients cannot SELECT staff `profiles` / `memberships` / HR tables. Storage `materials` reads require `can_read_attachment` on path segment `{org}/{attachment_id}/…`. SECURITY DEFINER helpers revoke `PUBLIC` execute (authenticated only).

`can_manage_brand` gates brand/project writes and attachment ACL for managers. Task UPDATEs require manager or assignee; a trigger blocks employees from changing status/assignee/title/dates (description-only, matching Django). Calendar SELECT is internal-only and project-scoped. `employee_profiles` are self-or-manager.

Further Data API depth (`09`): project UPDATE cannot change `brand_id`/`archived` except executives for archive; Storage inserts require `can_write_attachment`; feedback/shares use attachment ACL; employees cannot enumerate client profiles/memberships; brand/project member rosters are scoped; brand contact columns are revoked from direct SELECT (`rpc_brand_contacts` for managers).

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
