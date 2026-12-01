# Edge Functions (Singapore)

Deploy only to production SoR:

```bash
supabase functions deploy <name> --project-ref rtlmuclxvwdmoziwnzri
```

| Function | Purpose |
| --- | --- |
| `admin-notify` | Emails `aaminkhuslen@gmail.com` on signup / gated login requests (`verify_jwt=false`, shared `X-Memento-Notify-Secret`) |
| `registration-decide` | Stub for privileged registration decisions |

Service role stays in function secrets — never in the SPA.  
Do not deploy privileged functions to Seoul for production traffic.

`admin-notify` also accepts optional `RESEND_API_KEY`; otherwise FormSubmit delivers to Gmail (confirm the first activation mail).
