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

### After supabase cutover (target)

| Name | Value |
|------|--------|
| `VITE_DATA_BACKEND` | `supabase` |
| `VITE_SUPABASE_URL` | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Singapore **publishable** key only |
| `VITE_SUPABASE_ANON_KEY` | optional alias of publishable |

**Never** set service-role keys in Pages.

### Django mode (pre-cutover or rollback)

Cloudflare Pages Free does **not** proxy `/api`. Same-origin `/api` will 404
(see `frontend/public/_redirects`). Always set an absolute Django origin:

| Name | Value |
|------|--------|
| `VITE_DATA_BACKEND` | `django` |
| `VITE_FORCE_API_BASE` | `1` |
| `VITE_API_BASE` | Absolute Django origin (e.g. `https://api.example.com`) |

Ensure Django `CORS_ALLOWED_ORIGINS` / CSRF trusted origins include the Pages hostname.

## SPA routing

`frontend/public/_redirects`:

```
/api/*    /api-not-proxied.json   404
/*        /index.html             200
```

`/api/*` is excluded from the SPA catch-all on purpose so Django login/CSRF
never receive HTML. Supabase mode does not call same-origin `/api`.

## Rollback

1. Set `VITE_DATA_BACKEND=django`.
2. Set `VITE_FORCE_API_BASE=1` and absolute `VITE_API_BASE`.
3. Redeploy Pages.
4. Django continues on Singapore Postgres pooler; leave Seoul untouched.
