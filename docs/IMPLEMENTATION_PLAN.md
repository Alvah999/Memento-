# MEMENTO OS — Implementation Plan (Production)

Branch: `feature/supabase-production`  
Seoul project: `memento-os-seoul` (`njblvebphfsahfhsupfo`, `ap-northeast-2`)  
SPA (live): `https://memento-os-omega.vercel.app` · API (transition): `https://memento-os-api.vercel.app`

## Phase status

| Phase | Scope | Status |
|-------|--------|--------|
| 0 Inspect + docs | Repo, Figma, docs | Done (docs); Figma blocked |
| 1 Nav + layout | Mandatory sidebar; contextual access | Done (primary nav); contextual homes open |
| 2 Supabase structure | `config.toml`, migrations, seed, tests | Partial (migrations 01–13) |
| 3 Auth | Supabase Auth + MFA gates; dual-run | Dual-run SPA adapter done; MFA enroll UI pending |
| 4 Module cutover | Dashboard → Portal via PostgREST/RPC | Started (Dashboard + Projects list) |
| 5 Projects views | Table / Kanban / Gantt | Pending (needs Figma) |
| 6 Realtime + Storage | Chats, materials signed URLs | Pending |
| 7 Tests + CI | RLS, unit, Playwright, Actions | Scaffolding |
| 8 Preview deploy | Vercel Preview → staging Supabase | Pending approval |
| 9 Production | Migrations + smoke after explicit approval | Blocked until approval |

## Non-negotiables

- Do not remove Django until feature parity is verified.
- Default `VITE_DATA_BACKEND=django` until cutover flags flip.
- Never expose service-role keys to the browser.
- Do not disable RLS to unblock the UI.
- Do not invent Figma visuals when MCP is unavailable.

## Open blockers

1. **Figma MCP Starter rate limit** — cannot pull Master UI frames (`WbwkPrFZRqB6aSXv9hFPb3`). Need exported screenshots/assets or a plan upgrade before pixel-accurate Welcome/Auth/Kanban/Gantt work.
2. **Workload v1.1** — implemented in Django/Calendar already; full calendar-primary nav removal requires confirming contextual placement (see REQUIREMENTS_TRACEABILITY).
3. **Production migrate/deploy** — requires explicit human approval (this plan § Phase 9).
