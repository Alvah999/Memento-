# Security Checklist

## Secrets

- [ ] No service role / DB password / SMTP in git or `VITE_*`
- [ ] `.env` / `.env.local` gitignored
- [ ] Vercel Preview ≠ production Supabase keys

## AuthZ

- [x] RLS enabled on business tables (Seoul migrations)
- [x] Roles from memberships, not client metadata
- [x] Manager brand scope (`can_manage_brand`)
- [x] Project scope (`can_view_project`)
- [x] Client cannot read finance / staff PII / calendar internals
- [x] Task lifecycle fields not free-form UPDATE
- [x] `rpc_post_ledger` payment/expense only, no overpay, no archived
- [x] `project_receivable` not executable by `authenticated`
- [ ] MFA enforced for privileged roles in Auth UI + `require_privileged_mfa`
- [ ] Suspended memberships blocked on all policies

## CSRF / CORS (Django bridge)

- [x] CSRF token returned in JSON for cross-origin SPA
- [x] Localhost not trusted when `DEBUG=0`
- [x] `memento-os.vercel.app` blocklisted
- [x] `DJANGO_CROSS_SITE_COOKIES` opt-in

## Storage

- [x] Private `materials` / `backups` buckets
- [x] Read/write gated by attachment ACL helpers
- [ ] MIME/size validation in upload Edge Function or RPC

## Ops

- [ ] PITR / backup restore drill documented with owner
- [ ] Audit log coverage for finance + registration decide
- [ ] Dependency scanning in CI
