# API map — DRF endpoints → Supabase

Paths below omit `/api/v1` prefix.

## Auth

| DRF | Supabase |
|-----|----------|
| `GET auth/csrf` | N/A (JWT) |
| `POST auth/register` | `auth.signUp` + insert `registration_requests` |
| `POST auth/login` | `auth.signInWithPassword` (+ MFA challenge) |
| `POST auth/logout` | `auth.signOut` |
| `GET auth/me` | `profiles` + `memberships` select / RPC `me` |
| `POST auth/password/change` | `auth.updateUser({ password })` |

## Domain (representative)

| DRF | Supabase |
|-----|----------|
| `GET/POST brands` | `from('brands')` + RLS |
| `GET brands/:id` | `from('brands').eq('id', uuid)` |
| `GET/POST projects` | `rpc_create_project` (planned + members + finance + CEO notify); list via `projects` RLS |
| `POST projects/:id/{start,complete,archive}` | RPC `project_action` |
| `GET/POST/PATCH tasks…` | `tasks` + RPCs for start/submit |
| `GET approvals` / action | RPC `list_pending_approvals`, `decide_approval` |
| `attachments/*` | Storage upload + `attachments` row; `createSignedUrl` |
| `chats/*` | `messages` + Realtime channel `conversation:{id}` |
| `finance/*` | RPC `post_ledger`, `reverse_ledger`, view `finance_summary` |
| `reports/:kind` | Edge `reports-export` |
| `settings/*` | tables + RPC; MFA for privileged |
| registration decide / multi-brand | `rpc_registration_decide(..., p_brand_ids uuid[])` + `rpc_admin_set_brand_memberships` (aal2); see `docs/AGENT03_AUTH_APPROVAL_CONTRACT.md` |
| `client-portal/*` | RLS policies for `client` role |
| `workload/*` | SQL view / Edge (port from `workload.py`) |

## Error contract

Preserve SPA expectations where possible:

```json
{ "error": { "message": "…" } }
```

Map PostgREST / Auth errors in `frontend/src/lib/supabase/errors.ts`.
