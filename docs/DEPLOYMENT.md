# Deployment instructions (Supabase-first transition)

## Projects

| Name | Ref / URL | Region |
|------|-----------|--------|
| Supabase `memento-os-seoul` | `njblvebphfsahfhsupfo` | `ap-northeast-2` |
| Legacy Supabase `memento-os` | `rtlmuclxvwdmoziwnzri` | `ap-southeast-1` (Django DB) |
| Vercel SPA | https://memento-os-omega.vercel.app | CDN |
| Vercel Django API | https://memento-os-api.vercel.app | `sin1` (until retired) |

## Secrets (never commit)

### Vite / SPA

- `VITE_DATA_BACKEND=django` until cutover
- `VITE_API_BASE`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (publishable only)

### Django API (transition)

- `SUPABASE_DB_URL` (pooler)
- `DJANGO_SECRET_KEY`
- `DJANGO_ALLOWED_HOSTS`
- `DJANGO_CSRF_TRUSTED_ORIGINS`
- Cross-origin SPA: `GET /api/v1/auth/csrf/` returns `{ csrfToken }` in JSON (cookie alone is not readable across hosts); the SPA caches it for `X-CSRFToken`
- Set `DJANGO_CROSS_SITE_COOKIES=1` on the API host for dual-Vercel cookies (`SameSite=None`). Do **not** leave `http://localhost:5173` in `DJANGO_CSRF_TRUSTED_ORIGINS` on production.
- Local Vite origins are CSRF-trusted only when `DJANGO_DEBUG=1`
- Never trust `https://memento-os.vercel.app` (unrelated wallet app); SPA is `memento-os-omega.vercel.app`
- `DJANGO_CROSS_SITE_COOKIES`

### Edge Functions

- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

## Apply SQL

```bash
# Via CLI linked to Seoul
supabase db push --project-ref njblvebphfsahfhsupfo
# Or apply files under supabase/migrations/ with MCP / SQL editor in order
```

## Monitoring & backup

1. Supabase Dashboard → Observability (connections, auth).
2. Enable PITR / scheduled backups per plan.
3. Test restore quarterly; document RTO/RPO with the ops owner.
4. Keep Django `settings/backups` until Storage backup RPC is verified.
