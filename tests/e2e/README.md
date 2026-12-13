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

## Windows PowerShell baseline

Run from the repository root with Node 22, Python 3.12 and Docker Desktop's
Linux engine. Use a fresh directory under the ignored `backend/.venv` so the
existing workstation environments and linked project metadata stay separate.
The Playwright config expects free ports 5173 and 54321.

```powershell
node -v
py -3.12 -V
py -3.12 -m venv backend/.venv/baseline-py312
backend/.venv/baseline-py312/Scripts/python.exe -m pip install -r backend/requirements.txt
npm.cmd ci --prefix frontend
npm.cmd install --prefix backend/.venv/baseline-tools --no-audit --no-fund supabase@3.4.0
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) 'backend/.venv/baseline-browsers'
frontend/node_modules/.bin/playwright.cmd install chromium

$env:DOCKER_CONTEXT = 'desktop-linux'
docker info --format '{{.OSType}}'
$workdir = Join-Path (Get-Location) 'backend/.venv/baseline-local'
if (Test-Path $workdir) { throw 'Choose a fresh workdir or reuse the existing isolated stack explicitly.' }
$dest = New-Item -ItemType Directory (Join-Path $workdir 'supabase')
Copy-Item supabase/config.toml,supabase/migrations,supabase/seed.sql,supabase/functions -Destination $dest.FullName -Recurse
$cfg = Join-Path $dest.FullName 'config.toml'
$config = Get-Content $cfg -Raw -Encoding utf8
$config = $config -replace '(?m)^project_id = .*$', 'project_id = "mementos-baseline-win"'
$config = $config -replace 'https://mementosadmin\.vercel\.app|https://mementos-app\.vercel\.app', 'http://127.0.0.1:5173'
$config += "`r`n[local_smtp]`r`nport = 55324`r`n"
[IO.File]::WriteAllText($cfg, $config)
$cli = (Resolve-Path backend/.venv/baseline-tools/node_modules/.bin/supabase.cmd).Path
& $cli start --workdir $workdir -x studio,imgproxy,logflare,vector,supavisor | Out-Null
if ($LASTEXITCODE) { throw 'Local Supabase failed to start.' }

$db = 'supabase_db_mementos-baseline-win'
$OutputEncoding = [Text.UTF8Encoding]::new($false)
foreach ($file in (Get-ChildItem supabase/tests -Filter '*.sql' | Sort-Object Name)) {
    Get-Content $file.FullName -Raw -Encoding utf8 | docker exec -i $db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1
    if ($LASTEXITCODE) { throw "SQL smoke failed: $($file.Name)" }
}
Get-Content tests/e2e/seed.sql -Raw -Encoding utf8 | docker exec -i $db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1
if ($LASTEXITCODE) { throw 'Synthetic browser fixture seed failed.' }

# Force Playwright to start its own Vite instance with the loopback Supabase configuration.
$env:CI = '1'
$env:E2E_MAIL_URL = 'http://127.0.0.1:55324'
npm.cmd run test:e2e --prefix frontend
```

The first start applies the checked-in migrations and base seed. The copied
config uses the CLI v3 `[local_smtp]` name and a separate mail port so an older
synthetic stack can keep its default mail port. Apply the browser fixture only
to the database container for this workdir. PowerShell pipes it as UTF-8
because Windows PowerShell 5.1 defaults to ASCII for native command input.

The system-wide workflow spec uses the Supabase CLI v3 local Mailpit inbox for
confirmation and password recovery emails. The default is
`http://127.0.0.1:54324`. Set `E2E_MAIL_URL` when using a different loopback
port. The fixture makes the synthetic E2E organization the default for signups
on that stack so the synthetic Super Admin can review the requests.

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
  MFA dialog, leaves no stored session, sends no shell project request, and the
  API confirms role `client`.
- Eight business-operation cases exercise income and expense persistence, project draft
  recovery through CEO approval and archive, task prerequisites and versioned
  review, Calendar drag scheduling and recurrence, project chat and private
  Materials, equipment asset and booking edits, purchases through private
  receipt upload and posting, and geofenced attendance with personal KPI. The
  cross-brand fixture includes a restricted project, and the active attendance
  fixture lives in a separate synthetic organization so the staff role cases
  still verify the inactive default.

## Historical five-spec result (2026-12-10)

Two consecutive full runs of the five specs on the local Supabase stack passed
without reseeding between them: **5 passed** in 46.9 s, rerun 47.8 s
(ceo 10.9 s, client-denial 1.8 s, employee 11.2 s, manager 10.7 s,
super-admin 10.7 s). Uncaught page errors were zero for every role. The second
run proves the MFA cleanup: factors are read from `GET /auth/v1/user` and
deleted with the AAL2 token, so each run starts from enrollment rather than a
challenge. `npx tsc --noEmit` (including the specs) is clean.

## Browser observations

`Observed` captures console errors, uncaught page errors and HTTP >= 400 responses
(attached to each test as `observed-<role>.json`). Uncaught page errors must stay
empty. The older five-spec run observed bridge CSRF/logout requests and a Client
project read. At `65495cb`, native login attempts bridge cleanup only with a
visible legacy cookie, and the Client test checks that it sends no project read.
See the Windows Batch 1 entry in [the progress log](../../docs/PROGRESS.md) for
observations from the recovered ten-case suite.
