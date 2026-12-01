# Vercel-only deployment

MEMENTO OS ships on **Vercel only**. Cloudflare Workers / Pages are retired for this product.

## Projects

| Surface | Vercel project | Root |
| --- | --- | --- |
| SPA | `memento-os` | `frontend/` |
| Django API + Admin | `memento-os-api` | `backend/` |

## SPA (`frontend`)

- Framework: Vite
- Env (build-time): `VITE_DATA_BACKEND=supabase`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY`
- Rewrites: `/api/*` → Django API; SPA fallback to `index.html`

## API + Admin (`backend`)

- WSGI entry: `config/wsgi.py`
- Admin dashboard: Django `/admin/` + SPA `/admin` (Super Admin control center; `/control` redirects)
- Login: `aaminkhuslen@gmail.com` (staff/superuser on `accounts_user` and Supabase `super_admin`)
- Signup / gated login alerts go to `aaminkhuslen@gmail.com` (Edge `admin-notify` + optional Django SMTP)
- Required env: `DJANGO_DEBUG=0`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `SUPABASE_DB_URL` (or `DATABASE_URL`), `DJANGO_CSRF_TRUSTED_ORIGINS`, optional `DJANGO_CROSS_SITE_COOKIES=1`, optional `ADMIN_NOTIFY_EMAIL` / `EMAIL_HOST*`

Static admin assets are served via WhiteNoise (`STATIC_ROOT=staticfiles`).

## Do not use

- Root `wrangler.toml` / `workers/` Cloudflare Worker SPA
- `npm run cf:build`
- Cloudflare Workers Builds check as a required gate (Vercel + GitHub Actions are required)
