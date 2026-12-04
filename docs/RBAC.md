# Global Dynamic RBAC

Editable permission matrix for CEO / Manager / Employee. Super Admin retains full control. Client stays restricted and outside the matrix.

## Matrix (defaults)

| Permission | CEO | Manager | Employee |
| --- | --- | --- | --- |
| project.create | false | true | false |
| project.schedule.update | false | true | false |
| project.approve | true | false | false |
| calendar.update | true | true | false |
| project.recurrence.manage | false | true | false |
| report.write | true | true | true |
| report.approve | true | true | false |
| task.assign | true | true | false |

## Admin UI

`/admin/settings/access` — checkbox matrix, Save / Reset. Persists in `role_permissions`. Audited. No redeploy required.

## Runtime

- Frontend: `frontend/src/lib/authz.ts` (`can`, helpers)
- Supabase: `has_permission()`, `rpc_me().permissions.matrix`, write policies + RPCs (migrations 36–38)
- Django: `apps.domain.access.has_permission` / `require_permission` (loads `public.role_permissions` when present)

## Hard boundaries

- `report.write` does **not** unlock finance ledger mutations; money movement stays manager-tier + MFA on `rpc_post_ledger`.
- Free-form PostgREST `projects` UPDATE stays disabled; schedule/status changes go through gated actions/RPCs.
- `project.approve` does not grant schedule rewrite.

Changes refresh via `rpc_me` (admin Save calls `refresh()`; other sessions refresh on window focus).
