# Cloudflare Pages Free — MEMENTO OS SPA

Production SPA host (GitHub integration). Do not use Wrangler OAuth for this cutover.

## Create / connect project (Dashboard)

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. Repository: `Alvah999/Memento-`
3. Production branch: `main` (or the launch PR branch until merged)
4. Build settings:

| Setting | Value |
|---------|--------|
| Framework preset | Vite |
| Root directory | `frontend` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Node version | `20` (Environment variable `NODE_VERSION=20` if needed) |

## Production environment variables

Pages → project → **Settings** → **Environment variables** → **Production**:

| Name | Value |
|------|--------|
| `NODE_VERSION` | `20` |
| `VITE_DATA_BACKEND` | `supabase` |
| `VITE_SUPABASE_URL` | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Singapore publishable key from Supabase Dashboard → Project Settings → API |
| `VITE_SUPABASE_ANON_KEY` | Same as publishable/anon (legacy alias) |

**Never** set service-role keys. **Do not** set `VITE_API_BASE` for supabase mode.

## SPA routing

`frontend/public/_redirects` ships with the build:

```
/api/*    /api-not-proxied.json   404
/*        /index.html             200
```

## Deploy

After env vars are saved: **Deployments** → **Retry deployment** on the latest production commit, or push to the connected branch.

## Django rollback (pre-supabase SPA)

| Name | Value |
|------|--------|
| `VITE_DATA_BACKEND` | `django` |
| `VITE_FORCE_API_BASE` | `1` |
| `VITE_API_BASE` | Absolute Django API origin |

## Seoul

Do not point any production Pages env at `njblvebphfsahfhsupfo`.
