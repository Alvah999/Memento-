# Deployment Guide

## Environments

| Env | Supabase | Host | Notes |
|-----|----------|------|-------|
| Local | Singapore publishable keys / CLI | `npm run dev` | SQLite or Singapore pooler for Django |
| Staging / Preview | Separate project or empty seed — **not** prod Singapore writes from PR bots | Vercel Preview / CF Pages preview | Never point Preview at prod without read-only keys + approval |
| Production | `rtlmuclxvwdmoziwnzri` (Singapore) | Cloudflare Pages Free (target) / `memento-os-omega` until cutover | Explicit approval for migrations |

Seoul (`njblvebphfsahfhsupfo`) is **not** an active deploy target.

## Frontend

### Cloudflare Pages (target) — see `CLOUDFLARE_PAGES.md`

- Root: `frontend` · Build: `npm ci && npm run build` · Output: `dist`
- Redirects: `frontend/public/_redirects`

### Vercel (current SPA)

- Rewrites: `frontend/vercel.json` (SPA + `/api` bridge)

### Required env

```
VITE_DATA_BACKEND=django          # flip to supabase only after Phase 5 acceptance
VITE_SUPABASE_URL=https://rtlmuclxvwdmoziwnzri.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=    # alias: VITE_SUPABASE_ANON_KEY
VITE_API_BASE=https://memento-os-api.vercel.app   # while Django bridge lives
```

Never set service role, DB password, or SMTP secrets with `VITE_` prefix.

## Supabase CLI

```bash
supabase link --project-ref rtlmuclxvwdmoziwnzri
# db push only after backup + approval — see SINGAPORE_COMPATIBILITY_PLAN.md
```

## Production release gate

1. Encrypted Singapore backup verified  
2. Additive native schema + ETL + Auth (approved)  
3. Acceptance: auth, RLS, RPC, Storage  
4. Pages deploy with `VITE_DATA_BACKEND=supabase`  
5. Smoke: login, brand switch, project list, finance read, portal isolation  
6. Remove Seoul URLs from active env  
