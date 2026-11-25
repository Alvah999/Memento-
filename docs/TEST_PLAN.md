# Automated / manual test plan (Supabase cutover)

## Manual role matrix

| Case | Super Admin | CEO | Manager | Employee | Client |
|------|-------------|-----|---------|----------|--------|
| Login + session | ✓ | ✓ | ✓ | ✓ | ✓ |
| MFA required for finance/settings | ✓ | ✓ | — | — | — |
| Org isolation (other org 0 rows) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Brand UUID filter | ✓ | ✓ | ✓ | ✓ | — |
| Client materials only shared | — | — | — | — | ✓ |
| Task lifecycle | ✓ | ✓ | ✓ | assign | — |
| Approval concurrency (one pending) | ✓ | ✓ | ✓ | — | — |
| Duplicate payment blocked (idempotency) | ✓ | ✓ | ✓ | — | — |
| Finance NUMERIC(18,2) | ✓ | ✓ | ✓ | deny | deny |
| File signed URL permissions | ✓ | ✓ | ✓ | scoped | shared |
| Registration approve/reject | ✓ | deny | deny | deny | deny |

## Automated (CI)

1. `npm run build --prefix frontend` — typecheck + Vite build
2. SQL lint / `supabase db lint` when CLI available
3. Future: Playwright against staging with seeded Auth users
4. Future: `pgTAP` or SQL unit tests for RLS helpers

## Exit for Django removal

All matrix rows green on Seoul staging with `VITE_DATA_BACKEND=supabase` for two consecutive release candidates.
