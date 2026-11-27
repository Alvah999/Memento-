# Edge Functions (Singapore)

Deploy only to production SoR:

```bash
supabase functions deploy <name> --project-ref rtlmuclxvwdmoziwnzri
```

Service role stays in function secrets — never in the SPA.  
Do not deploy privileged functions to Seoul for production traffic.
