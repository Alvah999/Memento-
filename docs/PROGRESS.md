# Progress Log

## 2026-11-25 (Asia/Ulaanbaatar)

### Done

- Branched `feature/supabase-production` from hardened Supabase-first head (`65ef8ab`).
- Documented implementation, migration, deployment, security, traceability.
- **Figma MCP**: Starter plan rate-limited on Master file `WbwkPrFZRqB6aSXv9hFPb3` — cannot retrieve frames; continuing backend/nav/infra without inventing visuals.
- Aligned sidebar to mandatory WORKSPACE hierarchy (removed Tasks/Calendar from primary; People from Management).
- Topbar contextual links for Approvals + Notifications.
- Supabase `seed.sql` + `tests/` scaffolding; CI workflow; Vercel security headers; publishable key env alias.
- Bugbot #11: `memento_django` `BYPASSRLS` (Singapore applied) + CSRF body-token refresh after auth mutations.
- **Supabase Auth dual-run adapter** (`frontend/src/lib/auth.ts`):
  - `fetchMe` / `signIn` / `signOut` / `registerAccount` / `changePassword` switch on `VITE_DATA_BACKEND`
  - Seoul RPCs `rpc_submit_registration`, `rpc_registration_status` (migration `20261125_13`)
  - Pending / rejected / suspended gate on login
- **Module cutover start**: `frontend/src/lib/data.ts` + PostgREST list/summary for Dashboard, Projects, Tasks, Approvals, Materials under Supabase flag (default remains Django). Mutations still Django until RPCs land.

### Next

1. Obtain Figma exports or MCP upgrade → Welcome / Auth / Projects Kanban+Gantt.
2. Finish remaining adapters (Chats Realtime, CRM, Finance ledger, Reports Edge, Portal).
3. Automated RLS pgTAP / Deno tests.
4. Vercel Preview against staging — then request prod approval.

### Discrepancies filed

See `REQUIREMENTS_TRACEABILITY.md` (D1–D8).
