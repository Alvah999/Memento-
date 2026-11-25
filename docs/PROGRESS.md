# Progress Log

## 2026-11-25 (Asia/Ulaanbaatar)

### Done

- Branched `feature/supabase-production` from hardened Supabase-first head (`65ef8ab`).
- Documented implementation, migration, deployment, security, traceability.
- **Figma MCP**: Starter plan rate-limited on Master file `WbwkPrFZRqB6aSXv9hFPb3` — cannot retrieve frames; continuing backend/nav/infra without inventing visuals.
- Aligned sidebar to mandatory WORKSPACE hierarchy (removed Tasks/Calendar from primary; People from Management).
- Topbar contextual links for Approvals + Notifications.
- Supabase `seed.sql` + `tests/` scaffolding; CI workflow; Vercel security headers; publishable key env alias.

### Next

1. Obtain Figma exports or MCP upgrade → Welcome / Auth / Projects Kanban+Gantt.
2. Supabase Auth session adapter in SPA (dual-run).
3. Module adapters flipping reads to PostgREST under flag.
4. Automated RLS pgTAP / Deno tests.
5. Vercel Preview against staging — then request prod approval.

### Discrepancies filed

See `REQUIREMENTS_TRACEABILITY.md` (D1–D8).
