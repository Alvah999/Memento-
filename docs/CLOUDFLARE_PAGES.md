# Cloudflare Pages Free — MEMENTO OS SPA

Production SPA target after Singapore supabase cutover acceptance.

## Project settings

| Setting | Value |
|---------|--------|
| Root directory | `frontend` |
| Build command | `npm ci && npm run build` |
| Output directory | `dist` |
| Node | `20` |

## Environment variables (Pages → Settings → Environment variables)

| Name | Value |
|------|--------|
| `VITE_DATA_BACKEND` | `supabase` *(only after Phase 5 acceptance)* |
| `VITE_SUPABASE_URL` | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Singapore **publishable** key only |
| `VITE_SUPABASE_ANON_KEY` | optional alias of publishable |

**Never** set service-role keys in Pages.

Until cutover, keep `VITE_DATA_BACKEND=django` and point API via same-origin `/api` proxy or Django production URL as today.

## SPA routing

Add `frontend/public/_redirects`:

```
/*    /index.html   200
```

(Already scaffolded in-repo when present.)

## Rollback

Set `VITE_DATA_BACKEND=django` and redeploy Pages; Django continues on Singapore Postgres pooler.
