# Deployment instructions (Singapore production)

## Projects

| Name | Ref / URL | Region / role |
|------|-----------|---------------|
| Supabase `memento-os` (**production SoR**) | `rtlmuclxvwdmoziwnzri` | `ap-southeast-1` |
| Supabase `memento-os-seoul` | `njblvebphfsahfhsupfo` | `ap-northeast-2` — **untouched archive / reference** |
| Vercel SPA (current) | https://memento-os-omega.vercel.app | CDN |
| Cloudflare Pages (target) | see [`CLOUDFLARE_PAGES.md`](./CLOUDFLARE_PAGES.md) | Free |
| Vercel Django API (dual-run) | https://memento-os-api.vercel.app | `sin1` until retired |

Seoul→Singapore production migration is **cancelled**. Do not point active deploy env at Seoul.

## Secrets (never commit)

### Vite / SPA

- `VITE_DATA_BACKEND=django` until Singapore native cutover acceptance
- `VITE_API_BASE` (while Django bridge lives)
- `VITE_SUPABASE_URL=https://rtlmuclxvwdmoziwnzri.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable only; `VITE_SUPABASE_ANON_KEY` alias OK)

### Django API (dual-run on Singapore Postgres)

- `SUPABASE_DB_URL` (Singapore session pooler)
- `DJANGO_SECRET_KEY`
- `DJANGO_ALLOWED_HOSTS`
- `DJANGO_CSRF_TRUSTED_ORIGINS`
- Cross-origin SPA: `GET /api/v1/auth/csrf/` returns `{ csrfToken }` in JSON
- `DJANGO_CROSS_SITE_COOKIES=1` on the API host for dual-host cookies
- Never trust `https://memento-os.vercel.app` (unrelated wallet app)

### Edge Functions (Singapore only, when deployed)

- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
- `SUPABASE_URL=https://rtlmuclxvwdmoziwnzri.supabase.co`
- `SUPABASE_ANON_KEY` / publishable

## Apply SQL

**Blocked until** [`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md) + owner approval.

```bash
supabase link --project-ref rtlmuclxvwdmoziwnzri
# Then apply additive native migrations only — never reset
# supabase db push   # AFTER approval
```

## Monitoring & backup

1. Follow [`SINGAPORE_BACKUP_RUNBOOK.md`](./SINGAPORE_BACKUP_RUNBOOK.md) before DDL.
2. Dashboard → Observability (connections, auth).
3. Keep Django backups until Storage + native RPC backup verified.
