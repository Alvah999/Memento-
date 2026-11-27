# MEMENTO OS

Creative agency workspace for MEMENTO VIVERE. React + Vite SPA with a **dual-run** backend: Django REST (current production) and native Supabase on **Singapore** (permanent production SoR).

## Production architecture

**Primary backend:** Singapore Supabase `rtlmuclxvwdmoziwnzri` (`ap-southeast-1`).  
Seoul→Singapore migration is **cancelled**; Seoul is left untouched.

- Audit: [`docs/SINGAPORE_PRODUCTION_AUDIT.md`](docs/SINGAPORE_PRODUCTION_AUDIT.md)
- Compatibility plan: [`docs/SINGAPORE_COMPATIBILITY_PLAN.md`](docs/SINGAPORE_COMPATIBILITY_PLAN.md)
- Backup: [`docs/SINGAPORE_BACKUP_RUNBOOK.md`](docs/SINGAPORE_BACKUP_RUNBOOK.md)
- Cloudflare Pages: [`docs/CLOUDFLARE_PAGES.md`](docs/CLOUDFLARE_PAGES.md)
- Native SQL (apply to Singapore only after backup + approval): [`supabase/migrations/`](supabase/migrations/)
- SPA default: `VITE_DATA_BACKEND=django` until Singapore Auth + RLS + RPC acceptance
- Brand switcher loads brands by **UUID** from the API
- Security checklist: [`docs/SECURITY_CHECKLIST.md`](docs/SECURITY_CHECKLIST.md)


## Run

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
.venv/bin/python backend/manage.py migrate
.venv/bin/python backend/manage.py seed_demo
npm install --prefix frontend
.venv/bin/python backend/manage.py runserver 127.0.0.1:8000
npm run dev --prefix frontend
```

Open http://127.0.0.1:5173

Demo password: `MementoDemo12`

| Email | Role |
| --- | --- |
| admin@memento.mn | Super Admin |
| ceo@memento.mn | CEO |
| manager@memento.mn | Manager (Салхи, Тэнгэр) |
| nomin@memento.mn | Employee |
| baterdene@memento.mn | Employee |
| client@memento.mn | Client portal |

The seeded campaign `Хаврын кампанит ажил` is priced at 1,000,000 MNT, with 600,000 received and 300,000 expenses: receivable 400,000, estimated profit 700,000.

## What this build includes

Login with lockout, registration approval, role-scoped brands/projects/tasks, kanban and gantt, review and revision, project chat over REST, materials and client sharing, calendar, notifications, finance ledger, Excel/PDF reports, people workload, audit and JSON backup.

Local demos still work on SQLite. Production database is **Supabase Postgres** (project `memento-os`, region `ap-southeast-1`) — see `backend/supabase/README.md`. Set `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `DJANGO_SECRET_KEY` (copy from `backend/.env.example`). Sessions use Argon2id passwords. Chat updates by polling. TOTP, Redis channels, and private object storage are not wired in this workspace build. A deployment must set `DJANGO_DEBUG=0`, `DJANGO_SECRET_KEY`, and `DJANGO_ALLOWED_HOSTS`. Uploads are downloaded through the API, not from `/media/`.
