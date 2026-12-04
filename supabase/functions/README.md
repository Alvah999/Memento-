# Edge Functions (Singapore)

Deploy only to production SoR:

```bash
supabase functions deploy <name> --project-ref rtlmuclxvwdmoziwnzri
```

| Function | Purpose |
| --- | --- |
| `admin-notify` | Resend path (`verify_jwt=false`); requires Edge secrets below |
| `admin-user-ops` | Super Admin password recovery + global session revoke (`verify_jwt=true`) |
| `registration-decide` | Stub for privileged registration decisions |

Service role stays in function secrets — never in the SPA.  
Do not deploy privileged functions to Seoul for production traffic.

## `admin-notify` secrets (server-side only)

```bash
supabase secrets set \
  ADMIN_NOTIFICATION_EMAIL=aaminkhuslen@gmail.com \
  RESEND_API_KEY=re_xxx \
  EMAIL_FROM='MEMENTO OS <onboarding@resend.dev>' \
  APP_URL=https://mementosadmin.vercel.app \
  ADMIN_NOTIFY_SECRET='long-random-string' \
  --project-ref rtlmuclxvwdmoziwnzri
```

Then point runtime config at the Edge Function:

```sql
insert into public.app_runtime_config (key, value) values
  ('admin_notify_channel', 'edge'),
  ('admin_notify_url', 'https://rtlmuclxvwdmoziwnzri.supabase.co/functions/v1/admin-notify'),
  ('admin_notify_secret', 'same-as-ADMIN_NOTIFY_SECRET')
on conflict (key) do update set value = excluded.value;
```

Until Resend secrets are set, production keeps **FormSubmit via `pg_net`** (`admin_notify_channel=webhook`). Registration rows always land in `admin_email_outbox` with retry via `process_admin_email_outbox`.
