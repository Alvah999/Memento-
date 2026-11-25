# Edge Functions (Seoul)

Privileged operations that must not run with the anon key alone:

| Function | Purpose |
|----------|---------|
| `registration-decide` | Approve/reject registration + MFA gate |
| `reports-export` | XLSX/PDF generation |
| `backup-create` | Org JSON dump to `backups` bucket |
| `finance-privileged` | Optional wrapper around `rpc_post_ledger` with extra audit |

Deploy (after CLI login):

```bash
supabase functions deploy registration-decide --project-ref njblvebphfsahfhsupfo
```

Secrets: `SUPABASE_SERVICE_ROLE_KEY` only in function secrets — never in Vite.
