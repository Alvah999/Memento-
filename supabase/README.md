# Supabase (Seoul) — MEMENTO OS

| | |
|---|---|
| Project | `memento-os-seoul` |
| Ref | `njblvebphfsahfhsupfo` |
| Region | `ap-northeast-2` |
| API | `https://njblvebphfsahfhsupfo.supabase.co` |

Legacy Django database remains on Singapore `memento-os` until cutover.

## Migrations (apply order)

1. `20261125_01_extensions.sql`
2. `20261125_02_core_schema.sql`
3. `20261125_03_helpers.sql`
4. `20261125_04_rls_policies.sql`
5. `20261125_05_rpc_stubs.sql`
6. `20261125_06_storage_buckets.sql`

## Client

Frontend: `frontend/src/lib/supabase/` with `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.  
Never put the service role key in Vite.
