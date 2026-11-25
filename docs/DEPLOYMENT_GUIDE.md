# Deployment Guide

## Environments

| Env | Supabase | Vercel | Notes |
|-----|----------|--------|-------|
| Local | CLI / Seoul dev keys | `npm run dev` | SQLite or pooler optional for Django bridge |
| Staging / Preview | Seoul staging branch or separate project | Vercel Preview | Preview must **not** use production DB |
| Production | `njblvebphfsahfhsupfo` (Seoul) | `memento-os-omega` | Explicit approval required for migrations |

## Frontend (Vercel)

- Framework: Vite
- Root: `frontend`
- Install: `npm ci`
- Build: `npm run build`
- Output: `dist`
- Rewrites: `frontend/vercel.json` (SPA + optional `/api` bridge)

### Required env (Preview / Production)

```
VITE_DATA_BACKEND=django          # flip to supabase per module readiness
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=    # alias: VITE_SUPABASE_ANON_KEY
VITE_API_BASE=https://memento-os-api.vercel.app   # while Django bridge lives
```

Never set service role, DB password, or SMTP secrets with `VITE_` prefix.

### API bridge (transition)

`memento-os-api` must set `DJANGO_CROSS_SITE_COOKIES=1` and CSRF origins for **omega** only.  
`https://memento-os.vercel.app` is blocklisted (unrelated wallet app).

## Supabase

```bash
supabase link --project-ref njblvebphfsahfhsupfo
supabase db push   # staging first
supabase functions deploy
```

## GitHub Actions

Workflow: `.github/workflows/ci.yml` — frontend typecheck/build; optional Django tests when secrets present.

## Production release gate

1. Preview URL verified + RLS tests green  
2. Human approval recorded  
3. Apply pending Seoul migrations  
4. Production SPA deploy  
5. Smoke: login, brand switch, project list, finance read (manager), portal isolation (client)
