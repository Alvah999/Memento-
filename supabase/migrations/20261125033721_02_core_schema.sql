-- UP: core domain schema (Supabase-first, Seoul)
-- DOWN: drop tables in reverse FK order
-- Money: NUMERIC(18,2). PKs: UUID.

create type public.org_role as enum ('super_admin', 'ceo', 'manager', 'employee', 'client');
create type public.membership_status as enum ('active', 'suspended', 'deactivated');
create type public.registration_status as enum ('pending', 'approved', 'rejected');
create type public.project_status as enum ('planned', 'in_progress', 'done', 'archived');
create type public.task_status as enum ('todo', 'in_progress', 'in_review', 'revision', 'done');
create type public.priority_level as enum ('low', 'medium', 'high', 'urgent');
create type public.approval_status as enum ('pending', 'approved', 'revision');
create type public.ledger_kind as enum ('payment', 'expense', 'reversal');
create type public.attachment_kind as enum ('file', 'link');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  email_verified boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  email text not null default '',
  phone text not null default '',
  address text not null default '',
  website text not null default '',
  timezone text not null default 'Asia/Ulaanbaatar',
  currency text not null default 'MNT',
  language text not null default 'mn',
  primary_color text not null default '#7148D8',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role public.org_role not null,
  status public.membership_status not null default 'active',
  created_at timestamptz not null default timezone('utc', now()),
  unique (user_id, organization_id)
);

create table public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status public.registration_status not null default 'pending',
  assigned_role public.org_role,
  reason text not null default '',
  decided_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  decided_at timestamptz
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  archived boolean not null default false
);

create table public.employee_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  position text not null default '',
  employment_type text not null default 'full_time',
  employment_status text not null default 'active',
  weekly_hours numeric(5,1) not null default 40,
  hire_date date,
  skills text not null default ''
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  name text not null,
  lead_id uuid references public.profiles (id) on delete set null,
  archived boolean not null default false
);

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  unique (team_id, user_id)
);

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  description text not null default '',
  client_name text not null default '',
  contact_email text not null default '',
  contact_phone text not null default '',
  status text not null default 'active',
  color text not null default '#7148D8',
  primary_manager_id uuid references public.profiles (id) on delete set null,
  created_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index brands_org_name_idx on public.brands (organization_id, name);

create table public.brand_members (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  responsibility text not null default '',
  unique (brand_id, user_id)
);

create table public.client_brands (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  unique (brand_id, user_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete restrict,
  name text not null,
  description text not null default '',
  status public.project_status not null default 'planned',
  priority public.priority_level not null default 'medium',
  start_date date,
  due_date date,
  primary_manager_id uuid references public.profiles (id) on delete set null,
  created_by_id uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index projects_org_brand_idx on public.projects (organization_id, brand_id);

create table public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_role text not null default 'member',
  responsibility text not null default '',
  unique (project_id, user_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  parent_id uuid references public.tasks (id) on delete cascade,
  title text not null,
  description text not null default '',
  status public.task_status not null default 'todo',
  priority public.priority_level not null default 'medium',
  start_date date,
  due_date date,
  estimated_hours numeric(6,1),
  primary_assignee_id uuid references public.profiles (id) on delete set null,
  archived boolean not null default false,
  completed_at timestamptz,
  created_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index tasks_project_status_idx on public.tasks (project_id, status);

create table public.task_contributors (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  unique (task_id, user_id)
);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null,
  is_done boolean not null default false,
  required boolean not null default true
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  status public.approval_status not null default 'pending',
  reason text not null default '',
  comment text not null default '',
  requested_by_id uuid not null references public.profiles (id) on delete cascade,
  decided_by_id uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default timezone('utc', now()),
  decided_at timestamptz
);

-- Prefixed to avoid collision with Django domain_approval index of the same name.
create unique index native_one_pending_approval_per_task
  on public.approvals (task_id)
  where status = 'pending';

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  name text not null,
  description text not null default '',
  kind public.attachment_kind not null default 'file',
  storage_path text,
  external_url text,
  mime text not null default '',
  size bigint not null default 0,
  version integer not null default 1,
  archived boolean not null default false,
  uploaded_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.attachment_shares (
  id uuid primary key default gen_random_uuid(),
  attachment_id uuid not null references public.attachments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  unique (attachment_id, user_id)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects (id) on delete cascade
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

create table public.read_cursors (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default timezone('utc', now()),
  unique (conversation_id, user_id)
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  organizer_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  message text not null,
  url text not null default '',
  dedup_key text,
  read_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.project_finances (
  project_id uuid primary key references public.projects (id) on delete cascade,
  contract_amount numeric(18,2) not null default 0
);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind public.ledger_kind not null,
  amount numeric(18,2) not null check (amount >= 0),
  happened_on date not null,
  category text not null default '',
  note text not null default '',
  idempotency_key text,
  reverses_id uuid references public.ledger_entries (id) on delete set null,
  created_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

-- Prefixed to avoid collision with Django domain_ledgerentry index of the same name.
create unique index native_ledger_idempotency_once
  on public.ledger_entries (project_id, idempotency_key)
  where idempotency_key is not null and idempotency_key <> '';

create table public.client_feedback (
  id uuid primary key default gen_random_uuid(),
  attachment_id uuid not null references public.attachments (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'comment',
  body text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null default '',
  entity_id uuid,
  message text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  date date not null,
  name text not null
);

create table public.backup_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by_id uuid references public.profiles (id) on delete set null,
  path text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default timezone('utc', now())
);

create table public.login_attempts (
  id bigserial primary key,
  email text not null,
  success boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);
