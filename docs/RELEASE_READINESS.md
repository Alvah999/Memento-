# Release readiness — MEMENTO OS (2026-11-25, Asia/Ulaanbaatar)

## Stack merge order (do not invert)

| Order | PR | Branch | Base | Status |
|------:|----|--------|------|--------|
| 1 | [#14](https://github.com/Alvah999/Memento-/pull/14) | `cursor/memento-module-bugfix-bf44` | `main` | APPROVED · CI green · MERGEABLE |
| 2 | [#15](https://github.com/Alvah999/Memento-/pull/15) | `cursor/memento-supabase-mutations-bf44` | `#14` head | APPROVED · CI green · MERGEABLE · stacked |
| 3 | This branch | `cursor/memento-staging-adapters-bf44` | `#15` head | In progress |

**Merge rule:** merge #14 → then #15 → then staging-adapters. Never merge #15 to `main` first.

## Security review (#15)

- Cursor Security Agent checks: **SUCCESS** (no outstanding findings on head `0d5541f`).
- Bugbot MFA findings: **resolved** on same head.
- Approval Agent: **APPROVED**.

## Environments

| Env | Supabase | Vercel | Data backend |
|-----|----------|--------|--------------|
| Local | optional | `npm run dev` | `django` default |
| Preview (current) | **none wired** | `memento-os` Preview | Django via `VITE_API_BASE` |
| Staging (needed) | **Seoul branch `staging` — not created** | Preview env scoped to staging branch | `VITE_DATA_BACKEND=supabase` **only after staging exists** |
| Production | `njblvebphfsahfhsupfo` Seoul | `memento-os` Production | Django until parity + human approval |

### Critical isolation rule

**Never** set Preview `VITE_SUPABASE_URL` / publishable key to Seoul production (`njblvebphfsahfhsupfo`). Preview must use a staging branch/project with empty or seed data only.

### Staging branch cost (blocked — needs Amka approval)

Quoted Supabase branch compute: **~$0.01344 / hour** (~$10/mo if left on) on org `bkeeycwlcjsexbybcjwb`.  
Agent cannot call `confirm_cost` without explicit agreement. Reply **approve staging branch cost** to proceed.

After approval the agent will:

1. `create_branch` name=`staging` on Seoul  
2. Apply repo migrations through `20261125_18_*` on the branch `project_ref` only  
3. Run `supabase/tests/rls_smoke.sql` + advisors on staging  
4. Set Vercel Preview env (gitBranch-scoped) to staging publishable keys + `VITE_DATA_BACKEND=django` until smoke ready, then optionally `supabase` on a dedicated preview branch

## Verified tests (this cycle)

| Check | Result |
|-------|--------|
| #14 / #15 CI | All checks SUCCESS |
| #15 security | Clear |
| Frontend `npm run build` (staging-adapters) | Run in PR CI |
| Seoul authz (prior) | anon RPC EXECUTE false; RLS on |
| Preview SPA (Django) | HTTP 200 + security headers |
| Figma Master `WbwkPrFZRqB6aSXv9hFPb3` | Session created; **MCP Starter rate-limited** — frames not fetchable |

## Dual-run adapter matrix (frontend)

| Module | Django | Supabase dual-run |
|--------|--------|-------------------|
| Auth / me / register | yes | yes |
| Dashboard / Projects / Tasks lists | yes | yes |
| Approvals list + decide | yes | **yes** (`rpc_decide_approval`) |
| Materials download | yes | yes (signed URL) |
| Chats + Realtime | yes | yes |
| CRM / Directory | yes | yes |
| Finance summary + ledger post | yes | yes |
| Notifications | yes | yes |
| Portal | yes | yes |
| Settings org + MFA enroll | yes | **yes** (org update + TOTP) |
| Calendar feed + create event | yes | **yes** (`rpc_create_calendar_event`) |
| Reports tables | yes | **yes** (client aggregate; workload still Django) |
| Reports Edge xlsx/pdf | yes | **deferred** |
| Brands / People / Task mutations / Uploads | yes | partial / Django |
| Workload matrix | yes | Django |

Default remains **`VITE_DATA_BACKEND=django`**.

## Migrations pending on staging (not applied to Seoul prod in this pass)

- `20261125_18_approvals_calendar_rpc.sql` — approval decide RPC, calendar insert policy + create RPC, task guard bypass for lifecycle RPCs  
- Prior 01–17 already on Seoul; staging branch should receive full chain

## PRD module smoke checklist (15)

Use Django Preview today; re-run after staging Supabase flag:

1. Login / Register gate  
2. Dashboard + brand switcher (All / BLUSH / MOGUL / MOGUL+ / VENTURA / VIRTU)  
3. Projects (table)  
4. Tasks  
5. Approvals approve / revision  
6. Materials  
7. Chats  
8. Calendar + event create  
9. CRM  
10. Finance payment/expense  
11. Reports  
12. People  
13. Settings (org + password + MFA in supabase)  
14. Notifications  
15. Client Portal isolation  

Roles to sample: Super Admin, CEO, Manager, Employee, Client.

## Outstanding blockers (need Amka)

1. **Approve Supabase staging branch cost** (~$0.01344/h) — or provide an alternate staging project ref.  
2. **Figma plan / exports** — MCP Starter rate limit blocks Master UI verification.  
3. **Explicit approval** to merge #14/#15 (and later staging PR) to `main`.  
4. **Explicit approval** before any production migration/deploy or flipping production `VITE_DATA_BACKEND=supabase`.

## Deployment instructions (when unblocked)

1. Merge #14 then #15.  
2. Create staging branch; apply migrations 01–18 on staging only.  
3. Seed staging with non-production demo users/brands.  
4. Vercel Preview env (example targets — values from staging dashboard only):

```
VITE_API_BASE=https://memento-os-api.vercel.app
VITE_DATA_BACKEND=django
VITE_SUPABASE_URL=<staging project URL>
VITE_SUPABASE_PUBLISHABLE_KEY=<staging publishable>
```

5. Smoke Django Preview → flip a dedicated preview git branch to `VITE_DATA_BACKEND=supabase` → full PRD matrix.  
6. Human sign-off → production migrations → production SPA deploy.
