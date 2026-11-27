# MEMENTO OS — Implementation Plan (Production)

**Production SoR:** Singapore `rtlmuclxvwdmoziwnzri` (`ap-southeast-1`)  
Seoul (`njblvebphfsahfhsupfo`) left untouched — Singapore→Seoul migration cancelled.  
SPA (live): `https://memento-os-omega.vercel.app` · API (dual-run): `https://memento-os-api.vercel.app`  
Target SPA host: Cloudflare Pages Free ([`CLOUDFLARE_PAGES.md`](./CLOUDFLARE_PAGES.md))  
Track: [`SINGAPORE_COMPATIBILITY_PLAN.md`](./SINGAPORE_COMPATIBILITY_PLAN.md) · target complete **2026-12-05**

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
| 8 Preview deploy | Preview with Singapore publishable (read) / dual-run Django | Pending |
| 9 Production | Singapore additive native + ETL + Auth + CF Pages | Blocked on backup + approval |

## Non-negotiables

- Do not remove Django until feature parity is verified.
- Default `VITE_DATA_BACKEND=django` until cutover flags flip.
- Never expose service-role keys to the browser.
- Do not disable RLS to unblock the UI.
- Do not invent Figma visuals when MCP is unavailable.

## Open blockers

1. **Figma MCP Starter rate limit** — cannot pull Master UI frames (`WbwkPrFZRqB6aSXv9hFPb3`). Need exported screenshots/assets or a plan upgrade before pixel-accurate Welcome/Auth/Kanban/Gantt work.
2. **Workload v1.1** — implemented in Django/Calendar already; full calendar-primary nav removal requires confirming contextual placement (see REQUIREMENTS_TRACEABILITY).
3. **Singapore native cutover** — backup + explicit human approval before any live DDL (Phase 9 / compatibility plan).
4. **Auth password bridge** — Django Argon2 hashes are not GoTrue-compatible; choose reset vs demo re-seed vs Edge verify.
