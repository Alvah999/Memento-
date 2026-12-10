# Local Supabase browser E2E harness

Synthetic, local-only Playwright coverage for the real Supabase backend. Never
point these tests or the seed at a hosted/Singapore project, and never put the
service-role/secret key in this directory. Only the local anon/publishable key
is in `playwright.config.ts`.

## Prerequisites

- The local stack (`project_id rtlmuclxvwdmoziwnzri`) is running.
- `npm install` has run in `frontend/` (Playwright 1.52 is pinned because newer
  releases do not support Chromium on macOS 13 arm64).
- Apply the fixtures from the repo root (idempotent; also clears MFA factors so
  every run enrolls):

```sh
docker exec -i supabase_db_rtlmuclxvwdmoziwnzri \
  psql -U postgres -d postgres < tests/e2e/seed.sql
```

## Run

```sh
cd frontend
npm run test:e2e
```

`playwright.config.ts` starts Vite on `http://127.0.0.1:5173` with
`VITE_DATA_BACKEND=supabase`, `VITE_SUPABASE_URL=http://127.0.0.1:54321` and the
local anon/publishable key. The suite runs with one worker because MFA enrollment
is per-account and sequential.

## Accounts

All accounts share the synthetic local password `MementoE2E_local_2026!`.

| Email | Role |
| --- | --- |
| e2e-super@example.test | super_admin |
| e2e-ceo@example.test | ceo |
| e2e-manager@example.test | manager |
| e2e-employee@example.test | employee |
| e2e-client@example.test | client (intentionally rejected) |

## Coverage

- Every staff role signs in through the real form, enrolls TOTP, derives the
  6-digit code from the modal's otpauth secret and reaches the dashboard.
- Each staff role visits `/`, `/projects`, `/tasks`, `/calendar`, `/chats`,
  `/finance`, `/equipment`, `/people`, `/attendance`, `/kpi`, `/settings`.
- super_admin opens `/admin/overview`; ceo is redirected away from it.
- Employee sees the seeded project, task and equipment asset.
- Attendance is inactive by default: employee sees the inactive notice, no clock
  action, and `rpc_attendance_clock` raises `attendance_inactive` (22023).
- Manager has no review UI and `rpc_attendance_request_inbox` returns `forbidden`
  (42501) because `attendance.review`/`attendance.request.approve` default off.
- Client sign-in shows `Workspace access is restricted to staff.`, never opens the
  MFA dialog, leaves no stored session, and the API confirms role `client`.

## Recorded result (2026-12-10)

Two consecutive full runs of the five specs on the local Supabase stack passed
without reseeding between them: **5 passed** in 46.9 s, rerun 47.8 s
(ceo 10.9 s, client-denial 1.8 s, employee 11.2 s, manager 10.7 s,
super-admin 10.7 s). Uncaught page errors were zero for every role. The second
run proves the MFA cleanup: factors are read from `GET /auth/v1/user` and
deleted with the AAL2 token, so each run starts from enrollment rather than a
challenge. `npx tsc --noEmit` (including the specs) is clean.

## Expected browser noise

`Observed` captures console errors, uncaught page errors and HTTP >= 400 responses
(attached to each test as `observed-<role>.json`). Uncaught page errors must stay
empty. Two HTTP failures are expected locally: `auth.ts` probes the legacy Django
bridge on boot (`GET /api/v1/auth/csrf/` -> 404, `POST /api/v1/auth/logout/` ->
501) because no Django API runs behind Vite locally; production rewrites `/api/*`
to the API. The client-denial spec additionally records the transient
`GET /rest/v1/projects` 401 from the short-lived pre-rejection session.
