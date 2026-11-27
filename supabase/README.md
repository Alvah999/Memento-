# Supabase — MEMENTO OS (Singapore production)

| | |
|---|---|
| Project | `memento-os` (**production SoR**) |
| Ref | `rtlmuclxvwdmoziwnzri` |
| Region | `ap-southeast-1` |
| API | `https://rtlmuclxvwdmoziwnzri.supabase.co` |

Seoul `njblvebphfsahfhsupfo` is **not** an active target. Leave it untouched.

Singapore currently hosts the **Django ORM** schema. Native migrations below are applied **additively** only after backup + approval — see `docs/SINGAPORE_COMPATIBILITY_PLAN.md`.

## Migrations (apply order, Singapore, after approval)

`01`–`19` under `supabase/migrations/`. Prefer local Docker first:

```bash
npx supabase start
npx supabase db reset   # local only — never reset production Singapore
```

```bash
supabase link --project-ref rtlmuclxvwdmoziwnzri
# supabase db push   # ONLY after SINGAPORE_BACKUP_RUNBOOK + owner ACK
```

## Client

Frontend: `frontend/src/lib/supabase/` with Singapore `VITE_SUPABASE_URL` + publishable key.  
Default app mode remains Django (`VITE_DATA_BACKEND=django`) until cutover acceptance.  
Never put the service role key in Vite.
