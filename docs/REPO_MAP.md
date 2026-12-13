# MEMENTOS repository map

## Baseline

- Canonical checkout `./Memento-` from the workspace root. The recovered `integration/master-system` baseline is `65495cb7c710977fbbe1eb524829ce8c72b48bb4`, confirmed directly on GitHub at the start of the Windows Batch 1 run. The historical integration base was `680b412cdecd88d772d2ec0e11cf7283bb1997a4`.
- Read-only functional reference `./ventura-reference` from the workspace root, `origin/main` at `261a945e809dc6407f548bf25eb88123e7f39841`. Use `index.html` for attendance, booking and receipt flows, and `js/ventura-logic.js` plus `tests/logic-audit.js` for task and KPI rules and fixtures.
- The official app and admin aliases serve the same Vercel SPA deployment from `680b412`. The served bundle selects native Supabase and the documented Singapore project. The historical Vercel Django API is a separate deployment at the same commit. Live migration history and authenticated health are unverified.

## Entry points and verification

| Area | Source and tests |
| --- | --- |
| Shell and routes | `frontend/src/App.tsx` and `frontend/src/pages/`. Existing project, task, calendar, approvals, chat, files, people, finance, reports and Client surfaces. |
| Data and authorization | `frontend/src/lib/data.ts`, `auth.ts`, `authz.ts` and `supabase/client.ts`. The client selects an adapter at build time. The default in source is Django. |
| Django API and admin | `backend/config/urls.py`, `backend/apps/accounts/` and `backend/apps/domain/`. Use explicit synthetic settings and SQLite for `manage.py test`. The Django database bootstrap SQL lives in `backend/supabase/migrations/`. |
| Native database and storage | `supabase/migrations/`, `supabase/seed.sql`, `supabase/functions/` and `supabase/tests/`. Use disposable local Supabase. Migrations 78 and 79 define session AAL2 behavior that still needs owner and live-policy confirmation. |
| Ventura workspace | `frontend/src/lib/workspace.ts` connects Dashboard, People, Attendance, KPI and Equipment to the versioned `*batch3*.sql` migrations. Private purchases and receipts use the existing finance scope and a dedicated `finance-evidence` bucket. `supabase/tests/batch3_workspace_smoke.sql` checks formula fixtures and grants. |
| Build and baseline checks | `.github/workflows/ci.yml`, `.github/workflows/supabase-ci.yml`, `frontend/package-lock.json` and `scripts/test_rbac_*`. The standalone RBAC scripts check mirrored expectations. The seven SQL smoke files establish database enforcement. |
| Browser baseline | `frontend/playwright.config.ts`, `frontend/tests/e2e/` and `tests/e2e/seed.sql` use synthetic fixtures against a loopback Supabase stack. See [Windows recovery commands](../tests/e2e/README.md#windows-powershell-baseline) and the [requirements inventory](REQUIREMENTS_TRACEABILITY.md#windows-batch-1-baseline). |
| Core workflows | `business-ops.spec.ts` follows project intake and completion, task approval, recurring Calendar creation, chat notifications and Materials. The Batch 2 migrations add staff review feedback, task dependencies, chat read/notification handling and atomic completion/recurrence wrappers. |
| Brand and motion | `frontend/public/brand/m-os-clean.svg`, `frontend/public/brand/m-os-stack.svg` and `frontend/src/components/brand/MementosLogo.tsx` are the checked-in logo variants, introduced in `569ff7d`. The [Master UI file](https://www.figma.com/design/WbwkPrFZRqB6aSXv9hFPb3) contains earlier desktop Projects, Calendar and brand-switcher references. Final approved captures and original logo provenance still need confirmation. |

Use the native adapter for production parity. Run Django regression tests against its separate isolated database. Keep Ventura Firebase rules and data outside the implementation.
