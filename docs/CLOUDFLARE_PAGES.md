# Cloudflare — MEMENTO OS SPA

GitHub is already connected. Production target is the Cloudflare **`memento`** Workers Builds / Pages service (account `f037fcb978acdbaacdc9e9ee523e6de4`). Do not use Wrangler OAuth from agents for this cutover.

## Workers Builds settings (current GitHub integration)

Dashboard → Workers & Pages → **memento** → Settings:

| Setting | Value |
|---------|--------|
| Build command | `npm run cf:build` |
| Deploy command | leave default / Wrangler deploy from `wrangler.toml` |
| Root directory | `/` (repo root — contains `wrangler.toml`) |
| Node version | `20` (`NODE_VERSION=20`) |

`wrangler.toml` serves `frontend/dist` as static assets with SPA `not_found_handling`.

### Alternative: Cloudflare Pages project

If you recreate as Pages instead of Workers Builds:

| Setting | Value |
|---------|--------|
| Framework preset | Vite |
| Root directory | `frontend` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Node | `20` |

## Production environment variables

Inject at **build** time (Vite embeds them):

| Name | Value |
|------|--------|
| `NODE_VERSION` | `20` |
| `VITE_DATA_BACKEND` | `supabase` |
| `VITE_SUPABASE_URL` | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Singapore publishable key (Dashboard → API) |
| `VITE_SUPABASE_ANON_KEY` | Same as publishable/anon |

**Never** set service-role keys. **Do not** set `VITE_API_BASE` for supabase mode.

## SPA routing

- Workers assets: `not_found_handling = "single-page-application"` in `wrangler.toml`
- `/api/*` JSON 404: `workers/memento-spa.js` (Workers `_redirects` cannot use status `404`)
- Do not put SPA catch-all or `404` rules in `frontend/public/_redirects` — that fails Workers deploy

## Deploy

1. Confirm build env vars above.
2. Push to the connected branch **or** Deployments → **Retry** on latest commit.
3. Open the `*.workers.dev` / custom domain URL → `/login`.

## Django rollback

| Name | Value |
|------|--------|
| `VITE_DATA_BACKEND` | `django` |
| `VITE_FORCE_API_BASE` | `1` |
| `VITE_API_BASE` | Absolute Django API origin |

## Seoul

Do not point any production Cloudflare env at `njblvebphfsahfhsupfo`.
