# Supabase (Seoul) — MEMENTO OS

| | |
|---|---|
| Project | `memento-os-seoul` |
| Ref | `njblvebphfsahfhsupfo` |
| Region | `ap-northeast-2` |
| API | `https://njblvebphfsahfhsupfo.supabase.co` |

Legacy Django database remains on Singapore `memento-os` until cutover.

## Migrations (apply order)

`01`–`19` under `supabase/migrations/`. Phase 4 adds `20261125_19_lifecycle_materials_parity.sql`.

**Do not apply 18/19 to Seoul** without explicit approval. Prefer local Docker:

```bash
npx supabase start
npx supabase db reset
```

Parity notes: `docs/SUPABASE_PARITY.md`. Env template: `frontend/.env.supabase.local.example`.

## Client

Frontend: `frontend/src/lib/supabase/` with `VITE_SUPABASE_URL` + publishable/anon key.  
Default app mode remains Django (`VITE_DATA_BACKEND=django`).  
Never put the service role key in Vite.
