# Edge Functions (Singapore)

Deploy only to production SoR:

```bash
supabase functions deploy <name> --project-ref rtlmuclxvwdmoziwnzri
```

| Function | Purpose |
| --- | --- |
| `admin-notify` | Optional Resend path (`verify_jwt=false`); requires Edge secret `ADMIN_NOTIFY_SECRET` (no source fallback) + `RESEND_API_KEY` |
| `registration-decide` | Stub for privileged registration decisions |

Service role stays in function secrets — never in the SPA.  
Do not deploy privileged functions to Seoul for production traffic.

Production signup/login alerts default to **FormSubmit via `pg_net`** (no shared secret in git). Set `admin_notify_channel=edge` plus a non-empty `admin_notify_secret` in `app_runtime_config` only after configuring Edge secrets.
