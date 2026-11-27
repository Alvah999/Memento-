# Migration matrix — Django → Supabase

Legend: **Keep** = same concept · **Change** = shape/host change · **New** = not in Django today · **Deferred** = after parity

## Auth & identity

| Current (Django) | Supabase target | Notes |
|------------------|-----------------|-------|
| `accounts_user` (UUID, email login) | `auth.users` + `public.profiles` | Map `profiles.id = auth.uid()` |
| Session + CSRF cookies | Supabase Auth JWT (cookie or header) | SPA uses `@supabase/supabase-js` |
| `RegisterView` + `RegistrationRequest` | Auth signUp + `registration_requests` + RPC approve | Super Admin approval preserved |
| `LoginAttempt` lockout | Edge Function / Auth hooks + `login_attempts` | Port lockout rules |
| Password change | `supabase.auth.updateUser` | — |
| MFA/TOTP | **New** — Auth MFA enroll/challenge | Mandatory for `super_admin`, `ceo` |
| Account suspension | `memberships.status` + Auth ban / JWT claims | Never trust client role |

## Core domain tables

| Django model / table | Supabase table | Money / types | Status |
|----------------------|----------------|---------------|--------|
| `domain_organization` | `organizations` | — | Keep |
| `domain_membership` | `memberships` | roles enum | Keep + RLS |
| `domain_registrationrequest` | `registration_requests` | — | Keep |
| `domain_department` | `departments` | — | Keep |
| `domain_employeeprofile` | `employee_profiles` | — | Keep |
| `domain_team` (+ M2M) | `teams`, `team_members` | — | Keep |
| `domain_brand` | `brands` | — | Keep; UUID for filter |
| `domain_brandmember` | `brand_members` | — | Keep |
| `domain_clientbrand` | `client_brands` | — | Keep |
| `domain_project` | `projects` | — | Keep |
| `domain_projectmember` | `project_members` | — | Keep |
| `domain_task` (+ parent) | `tasks` | `estimated_hours NUMERIC(6,1)` | Keep |
| `domain_taskcontributor` | `task_contributors` | — | Keep |
| `domain_checklistitem` | `checklist_items` | — | Keep |
| `domain_comment` | `comments` | — | Keep |
| `domain_approval` | `approvals` | one pending / task | Keep + RPC |
| `domain_attachment` (+ share M2M) | `attachments`, `attachment_shares` | Storage path | Change |
| `domain_conversation` | `conversations` | — | Keep |
| `domain_message` | `messages` | Realtime | Change transport |
| `domain_readcursor` | `read_cursors` | — | Keep |
| `domain_calendarevent` | `calendar_events` | — | Keep |
| `domain_notification` | `notifications` | Realtime | Change transport |
| `domain_projectfinance` | `project_finances` | **NUMERIC(18,2)** | Change precision |
| `domain_ledgerentry` | `ledger_entries` | **NUMERIC(18,2)** + idempotency | Change precision |
| `domain_clientfeedback` | `client_feedback` | — | Keep |
| `domain_auditlog` | `audit_logs` | — | Keep |
| `domain_holiday` | `holidays` | — | Keep |
| `domain_backuprecord` | `backup_records` | Storage | Change |

## API endpoints → Supabase surface

| Django path | Supabase approach | Cutover order |
|-------------|-------------------|---------------|
| `/auth/*` | Auth SDK + small Edge for registration gates | 1 |
| `/brands/*` | Table + RLS; dropdown by UUID | 2 |
| `/projects/*`, `/tasks/*` | Tables + RLS + RPCs for lifecycle | 3 |
| `/approvals/*` | RPC `approve_task` / `request_revision` (transactional) | 4 |
| `/finance/*` | RPC `post_ledger` / `reverse_ledger` | 5 |
| `/attachments/*` | Storage + metadata table + signed URLs | 6 |
| `/chats/*` | Realtime on `messages` | 7 |
| `/notifications/*` | Realtime + table | 7 |
| `/calendar/*`, `/workload/*` | Views/RPC (reuse Django workload logic as SQL/Edge) | 8 |
| `/reports/*` | Edge Function generate xlsx/pdf | 9 |
| `/settings/*`, `/client-portal/*` | Tables + RLS + RPC | 10 |
| `/dashboard/summary/`, `/search/` | SQL views / RPC | 11 |

## Frontend modules

| Module | File(s) | Backend today | Supabase cutover |
|--------|---------|---------------|------------------|
| Login / Register | `pages/Login.tsx` | Django auth | Auth SDK |
| Shell / brand | `App.tsx`, `brand.tsx` | Hardcoded names → **UUID brands** | Brands query |
| Dashboard | `Dashboard.tsx` | REST | RPC/view |
| Brands / Projects / Tasks | pages | REST | Tables |
| Approvals | `Approvals.tsx` | REST | RPC |
| Calendar / Workload | Calendar, WorkloadMatrix | REST | Views |
| Chats | `Chats.tsx` | Poll REST | Realtime |
| Files | `Files.tsx` | Upload REST | Storage |
| CRM | `Crm.tsx` | REST | **Preserve** until CRM scope clarified |
| People / Finance / Reports | pages | REST | Tables/RPC/Edge |
| Notifications / Settings | pages | REST | Tables/RPC |
| Portal | `Portal.tsx` | REST | RLS client policies |

## Permission mapping (RLS helpers)

| Role | Helper intent |
|------|----------------|
| Super Admin | Org-wide read/write; registration; audit; backups |
| CEO | Org-wide ops; org settings; no audit dump unless granted |
| Manager | Brands/projects in membership; approvals; finance |
| Employee | Assigned projects/tasks; limited writes |
| Client | `client_brands` + `attachment_shares` only |

Claims: `auth.uid()` → `memberships` where `status = 'active'`. Privileged MFA: Edge/RPC checks `aal` / MFA enrolled for `super_admin`/`ceo`.

## Schema gaps vs approved ERD intent

| Topic | Django today | Target |
|-------|--------------|--------|
| Finance decimals | `Decimal(14,0)` | `NUMERIC(18,2)` |
| Auth provider | Custom user table | Supabase Auth |
| File bytes | Local/media on serverless (ephemeral) | Private Storage |
| Chat | Polling | Realtime |
| MFA | Missing | Required for privileged |
| Brand switcher | Hardcoded strings | Dynamic UUID list |
| Region | Singapore (prod SoR) | Native schema on Singapore (Seoul reference only) |

## Dual-run flags

| Variable | Purpose |
|----------|---------|
| `VITE_DATA_BACKEND` | `django` (default) \| `supabase` (after Singapore native acceptance) |
| `VITE_SUPABASE_URL` | `https://rtlmuclxvwdmoziwnzri.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` / publishable | Singapore publishable only |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge / server only — never Vite |
