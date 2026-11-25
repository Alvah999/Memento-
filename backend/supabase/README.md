# MEMENTO OS × Supabase

Supabase project **memento-os** hosts the production Postgres database for the Django API.

| | |
|---|---|
| Project ref | `rtlmuclxvwdmoziwnzri` |
| Region | `ap-southeast-1` |
| API URL | `https://rtlmuclxvwdmoziwnzri.supabase.co` |

## Setup

1. Copy `backend/.env.example` → `backend/.env` (`config/settings.py` loads it automatically)
2. In the Supabase dashboard → **Project Settings → Database**, copy a **session pooler (:5432)** or **direct** URI into `SUPABASE_DB_URL` (avoid transaction pooler `:6543` unless needed)
3. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` (Project Settings → API)
4. Set a strong `DJANGO_SECRET_KEY`
5. Install deps and migrate (schema is already applied; this is a no-op if `django_migrations` is filled):

```bash
cd backend
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

Without `SUPABASE_DB_URL`, Django falls back to local SQLite (`db.sqlite3`) for offline demos.

## Schema

SQL under `migrations/` mirrors the Django model schema (accounts + domain + Django system tables). Apply order:

1. `20261124_01_django_tables.sql`
2. `20261124_02_django_constraints.sql`
3. `20261124_03_django_migrations_log.sql`

New model changes should go through normal `python manage.py makemigrations` / `migrate` against Supabase.

## Cursor MCP + skills

Project MCP config lives in `.cursor/mcp.json` (scoped to `rtlmuclxvwdmoziwnzri`). In Cursor IDE / CLI:

```bash
agent mcp enable supabase
agent mcp login supabase
agent mcp list
```

Optional agent skills (already vendored under `.agents/skills/`):

```bash
npx skills add supabase/agent-skills
```

## Auth model

The web app continues to use the **Django / DRF session API**. Supabase Auth is not required for the first cut; Postgres is the managed database.

## Data API lockdown

Django tables live in `public` but must **not** be reachable via the Supabase anon key / PostgREST.

Migration `20261124_04_lock_down_data_api.sql`:

- `REVOKE`s table/sequence privileges from `anon` and `authenticated`
- Enables **Row Level Security** on all app tables (no permissive policies)

Django connects with the database owner URI (`SUPABASE_DB_URL`) and is unaffected. Do not add broad `anon` policies unless you intentionally move reads to the Data API.
