-- Local-only, idempotent E2E fixtures for the Memento OS Supabase stack.
-- Synthetic accounts only. Never apply this to a hosted/production project.
--
-- Apply with:
--   docker exec -i supabase_db_rtlmuclxvwdmoziwnzri \
--     psql -U postgres -d postgres < tests/e2e/seed.sql
--
-- The shared password for every account is:
--   MementoE2E_local_2026!
--
-- Every run removes the seeded users' MFA factors so the browser flow always
-- starts at enrollment and the test can derive the current TOTP code from the
-- secret rendered in the enrollment modal.

\set ON_ERROR_STOP on
begin;

create extension if not exists pgcrypto;

-- Fixed identifiers keep reruns deterministic.
-- org     11111111-1111-4111-8111-111111111111
-- users   10000000-0000-4000-8000-00000000000{1..5}
-- brand   22222222-2222-4222-8222-222222222222
-- project 33333333-3333-4333-8333-333333333333
-- task    44444444-4444-4444-8444-444444444444
-- asset   55555555-5555-4555-8555-555555555555

-- Public registration targets the oldest organization. Route local signups to
-- the same synthetic organization as the browser Super Admin.
insert into public.organizations (id, name, slug, timezone, currency, language, created_at)
values (
  '11111111-1111-4111-8111-111111111111',
  'Memento E2E Local',
  'memento-e2e-local',
  'Asia/Ulaanbaatar',
  'MNT',
  'en',
  '2000-01-01T00:00:00Z'
)
on conflict (id) do update set
  name = excluded.name,
  slug = excluded.slug,
  timezone = excluded.timezone,
  currency = excluded.currency,
  language = excluded.language,
  created_at = excluded.created_at;

-- Five GoTrue users. The auth.users trigger creates profiles and, because no
-- membership exists at insert time, a pending registration_request; the latter
-- is removed after memberships are in place.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  is_sso_user, is_anonymous, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'e2e-super@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"E2E","last_name":"Super Admin"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'e2e-ceo@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"E2E","last_name":"CEO"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000003',
   'authenticated', 'authenticated', 'e2e-manager@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"E2E","last_name":"Manager"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000004',
   'authenticated', 'authenticated', 'e2e-employee@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"E2E","last_name":"Employee"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000005',
   'authenticated', 'authenticated', 'e2e-client@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"E2E","last_name":"Client"}'::jsonb,
   false, false, now(), now())
on conflict (id) do update set
  aud = excluded.aud,
  role = excluded.role,
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  raw_app_meta_data = excluded.raw_app_meta_data,
  raw_user_meta_data = excluded.raw_user_meta_data,
  is_sso_user = false,
  is_anonymous = false,
  updated_at = now();

-- GoTrue scans these token columns into non-nullable strings.
update auth.users set
  confirmation_token = coalesce(confirmation_token, ''),
  recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''),
  email_change = coalesce(email_change, ''),
  email_change_token_current = coalesce(email_change_token_current, ''),
  phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''),
  reauthentication_token = coalesce(reauthentication_token, '')
where email like 'e2e-%@example.test';

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  u.id::text,
  u.id,
  jsonb_build_object(
    'sub', u.id::text,
    'email', u.email,
    'email_verified', true,
    'phone_verified', false
  ),
  'email',
  now(), now(), now()
from auth.users u
where u.email like 'e2e-%@example.test'
on conflict (provider_id, provider) do update set
  identity_data = excluded.identity_data,
  updated_at = now();

insert into public.profiles (id, email, first_name, last_name, phone, email_verified, is_active)
values
  ('10000000-0000-4000-8000-000000000001', 'e2e-super@example.test', 'E2E', 'Super Admin', '', true, true),
  ('10000000-0000-4000-8000-000000000002', 'e2e-ceo@example.test', 'E2E', 'CEO', '', true, true),
  ('10000000-0000-4000-8000-000000000003', 'e2e-manager@example.test', 'E2E', 'Manager', '', true, true),
  ('10000000-0000-4000-8000-000000000004', 'e2e-employee@example.test', 'E2E', 'Employee', '', true, true),
  ('10000000-0000-4000-8000-000000000005', 'e2e-client@example.test', 'E2E', 'Client', '', true, true)
on conflict (id) do update set
  email = excluded.email,
  first_name = excluded.first_name,
  last_name = excluded.last_name,
  phone = excluded.phone,
  email_verified = excluded.email_verified,
  is_active = excluded.is_active,
  updated_at = now();

insert into public.memberships (user_id, organization_id, role, status)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'super_admin', 'active'),
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'ceo', 'active'),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'manager', 'active'),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'employee', 'active'),
  ('10000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'client', 'active')
on conflict (user_id, organization_id) do update set
  role = excluded.role,
  status = excluded.status;

-- The auth.users trigger queues a registration request when no membership
-- exists yet. Seed users are already members, so drop any queued request.
delete from public.registration_requests
where user_id in (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005'
);

-- Deterministic MFA: every run starts at enrollment and exposes a fresh secret.
delete from auth.mfa_factors
where user_id in (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005'
);

-- Clear intake drafts so autosave version races cannot leak across suite runs.
delete from public.project_intake_drafts
where owner_id in (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005'
);

insert into public.brands (
  id, organization_id, name, description, status, primary_manager_id, created_by_id
)
values (
  '22222222-2222-4222-8222-222222222222',
  '11111111-1111-4111-8111-111111111111',
  'E2E Brand Aurora',
  'Synthetic brand for local browser tests.',
  'active',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000001'
)
on conflict (id) do update set
  organization_id = excluded.organization_id,
  name = excluded.name,
  description = excluded.description,
  status = excluded.status,
  primary_manager_id = excluded.primary_manager_id,
  created_by_id = excluded.created_by_id,
  updated_at = now();

insert into public.brand_members (brand_id, user_id, responsibility)
values
  ('22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000003', 'Manager'),
  ('22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000004', 'Employee')
on conflict (brand_id, user_id) do update set responsibility = excluded.responsibility;

-- Three distinct synthetic employees (Designer / Marketing / Photographer) for
-- multi-assignee QA. Shared password: MementoE2E_local_2026!
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  is_sso_user, is_anonymous, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000011',
   'authenticated', 'authenticated', 'e2e-designer@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"Anya","last_name":"Designer"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000012',
   'authenticated', 'authenticated', 'e2e-marketing@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"Bat","last_name":"Marketing"}'::jsonb,
   false, false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-4000-8000-000000000013',
   'authenticated', 'authenticated', 'e2e-photographer@example.test',
   crypt('MementoE2E_local_2026!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"first_name":"Chinzo","last_name":"Photographer"}'::jsonb,
   false, false, now(), now())
on conflict (id) do update set
  aud = excluded.aud,
  role = excluded.role,
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  raw_app_meta_data = excluded.raw_app_meta_data,
  raw_user_meta_data = excluded.raw_user_meta_data,
  is_sso_user = false,
  is_anonymous = false,
  updated_at = now();

update auth.users set
  confirmation_token = coalesce(confirmation_token, ''),
  recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''),
  email_change = coalesce(email_change, ''),
  email_change_token_current = coalesce(email_change_token_current, ''),
  phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''),
  reauthentication_token = coalesce(reauthentication_token, '')
where id in (
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000000013'
);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011',
   jsonb_build_object('sub', '10000000-0000-4000-8000-000000000011', 'email', 'e2e-designer@example.test', 'email_verified', true),
   'email', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000012',
   jsonb_build_object('sub', '10000000-0000-4000-8000-000000000012', 'email', 'e2e-marketing@example.test', 'email_verified', true),
   'email', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000013',
   jsonb_build_object('sub', '10000000-0000-4000-8000-000000000013', 'email', 'e2e-photographer@example.test', 'email_verified', true),
   'email', now(), now(), now())
on conflict (provider_id, provider) do update set
  identity_data = excluded.identity_data,
  updated_at = now();

insert into public.profiles (id, email, first_name, last_name, phone, email_verified, is_active)
values
  ('10000000-0000-4000-8000-000000000011', 'e2e-designer@example.test', 'Anya', 'Designer', '', true, true),
  ('10000000-0000-4000-8000-000000000012', 'e2e-marketing@example.test', 'Bat', 'Marketing', '', true, true),
  ('10000000-0000-4000-8000-000000000013', 'e2e-photographer@example.test', 'Chinzo', 'Photographer', '', true, true)
on conflict (id) do update set
  email = excluded.email,
  first_name = excluded.first_name,
  last_name = excluded.last_name,
  email_verified = excluded.email_verified,
  is_active = excluded.is_active,
  updated_at = now();

insert into public.memberships (user_id, organization_id, role, status)
values
  ('10000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'employee', 'active'),
  ('10000000-0000-4000-8000-000000000012', '11111111-1111-4111-8111-111111111111', 'employee', 'active'),
  ('10000000-0000-4000-8000-000000000013', '11111111-1111-4111-8111-111111111111', 'employee', 'active')
on conflict (user_id, organization_id) do update set
  role = excluded.role,
  status = excluded.status;

delete from public.registration_requests
where user_id in (
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000000013'
);

-- E2E-org BLUSH (product seed BLUSH lives in a different organization_id and is
-- invisible to e2e-* memberships). Keep A/B/C MFA factors (no wipe).
insert into public.brands (
  id, organization_id, name, description, status, primary_manager_id, created_by_id
)
values (
  '22222222-2222-4222-8222-222222222224',
  '11111111-1111-4111-8111-111111111111',
  'BLUSH',
  'Synthetic BLUSH brand for local Winter Campaign QA.',
  'active',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000001'
)
on conflict (id) do update set
  organization_id = excluded.organization_id,
  name = excluded.name,
  description = excluded.description,
  status = excluded.status,
  primary_manager_id = excluded.primary_manager_id,
  created_by_id = excluded.created_by_id,
  updated_at = now();

insert into public.brand_members (brand_id, user_id, responsibility)
values
  ('22222222-2222-4222-8222-222222222224', '10000000-0000-4000-8000-000000000003', 'Manager'),
  ('22222222-2222-4222-8222-222222222224', '10000000-0000-4000-8000-000000000011', 'Designer'),
  ('22222222-2222-4222-8222-222222222224', '10000000-0000-4000-8000-000000000012', 'Marketing'),
  ('22222222-2222-4222-8222-222222222224', '10000000-0000-4000-8000-000000000013', 'Photographer'),
  ('22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000011', 'Designer'),
  ('22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000012', 'Marketing'),
  ('22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000013', 'Photographer')
on conflict (brand_id, user_id) do update set responsibility = excluded.responsibility;

-- Project inserts must pass the mutation guard used by the project RPCs.
set local app.project_rpc = '1';

insert into public.projects (
  id, organization_id, brand_id, name, description, status, priority,
  start_date, due_date, primary_manager_id, created_by_id
)
values (
  '33333333-3333-4333-8333-333333333333',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'E2E Project Phoenix',
  'Synthetic project visible to seeded staff.',
  'in_progress',
  'high',
  current_date,
  current_date + 30,
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000003'
)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  status = excluded.status,
  priority = excluded.priority,
  start_date = excluded.start_date,
  due_date = excluded.due_date,
  primary_manager_id = excluded.primary_manager_id,
  updated_at = now();

insert into public.brands (id, organization_id, name, status, created_by_id)
values (
  '22222222-2222-4222-8222-222222222223', '11111111-1111-4111-8111-111111111111',
  'E2E Restricted Brand', 'active', '10000000-0000-4000-8000-000000000001'
) on conflict (id) do nothing;

insert into public.projects (id, organization_id, brand_id, name, status, created_by_id)
values (
  '33333333-3333-4333-8333-333333333334', '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222223', 'E2E Restricted Project', 'in_progress',
  '10000000-0000-4000-8000-000000000001'
) on conflict (id) do nothing;

insert into public.project_members (project_id, user_id, project_role, responsibility)
values
  ('33333333-3333-4333-8333-333333333333', '10000000-0000-4000-8000-000000000003', 'manager', 'Manager'),
  ('33333333-3333-4333-8333-333333333333', '10000000-0000-4000-8000-000000000004', 'member', 'Employee')
on conflict (project_id, user_id) do update set
  project_role = excluded.project_role,
  responsibility = excluded.responsibility;

-- Replace the synthetic task row (UPDATE path needs auth context for schedule fields).
select set_config('app.task_rpc', '1', true);
select set_config('app.task_tree_rpc', '1', true);
delete from public.tasks where id = '44444444-4444-4444-8444-444444444444';
insert into public.tasks (
  id, project_id, title, description, status, priority,
  due_date, primary_assignee_id, created_by_id
)
values (
  '44444444-4444-4444-8444-444444444444',
  '33333333-3333-4333-8333-333333333333',
  'E2E Task Site survey',
  'Synthetic task assigned to the seeded employee.',
  'in_progress',
  'high',
  current_date + 7,
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000003'
);
select set_config('app.task_rpc', '', true);
select set_config('app.task_tree_rpc', '', true);

insert into public.equipment_assets (
  id, organization_id, brand_id, name, created_by,
  category, purpose, serial_number, registration_number, value
)
values (
  '55555555-5555-4555-8555-555555555555',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'E2E Camera Kit',
  '10000000-0000-4000-8000-000000000001',
  'Camera',
  'Synthetic field kit for local equipment tests.',
  'E2E-SN-001',
  'E2E-REG-001',
  1500000
)
on conflict (id) do update set
  organization_id = excluded.organization_id,
  brand_id = excluded.brand_id,
  name = excluded.name,
  category = excluded.category,
  purpose = excluded.purpose,
  serial_number = excluded.serial_number,
  registration_number = excluded.registration_number,
  value = excluded.value;

insert into public.project_finances(project_id,contract_amount)
values ('33333333-3333-4333-8333-333333333333',1000000)
on conflict (project_id) do update set contract_amount = excluded.contract_amount;

-- The active-policy browser scenario has its own synthetic organization.
do $attendance_fixture$
declare
  org constant uuid := '11111111-1111-4111-8111-111111111112';
  staff constant uuid := '10000000-0000-4000-8000-000000000007';
  reviewer constant uuid := '10000000-0000-4000-8000-000000000008';
  actor record;
begin
  insert into public.organizations (id,name,slug,timezone,currency,language)
    values (org,'Memento E2E Attendance','memento-e2e-attendance','Asia/Ulaanbaatar','MNT','en')
    on conflict (id) do nothing;
  for actor in select * from (values
    (staff,'e2e-attendance-staff@example.test','Staff','employee'::public.org_role),
    (reviewer,'e2e-attendance-owner@example.test','Owner','super_admin'::public.org_role)
  ) as fixtures(id,email,last_name,role) loop
    insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
      raw_app_meta_data,raw_user_meta_data,is_sso_user,is_anonymous,created_at,updated_at,
      confirmation_token,recovery_token,email_change_token_new,email_change,email_change_token_current,
      phone_change,phone_change_token,reauthentication_token)
      select u.instance_id,actor.id,u.aud,u.role,actor.email,u.encrypted_password,now(),
        u.raw_app_meta_data,jsonb_build_object('first_name','Operational','last_name',actor.last_name),
        false,false,now(),now(),'','','','','','','',''
      from auth.users u where u.id = '10000000-0000-4000-8000-000000000004'
      on conflict (id) do nothing;
    insert into auth.identities (provider_id,user_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
      values (actor.id::text,actor.id,jsonb_build_object('sub',actor.id,'email',actor.email,'email_verified',true),
        'email',now(),now(),now()) on conflict (provider_id,provider) do nothing;
    insert into public.profiles (id,email,first_name,last_name,email_verified,is_active)
      values (actor.id,actor.email,'Operational',actor.last_name,true,true)
      on conflict (id) do update set is_active = true;
    insert into public.memberships (user_id,organization_id,role,status)
      values (actor.id,org,actor.role,'active') on conflict (user_id,organization_id) do nothing;
    delete from public.registration_requests where user_id = actor.id;
    delete from auth.mfa_factors where user_id = actor.id;
  end loop;
  delete from public.kpi_monthly_snapshots where organization_id = org;
  delete from public.attendance_events where organization_id = org;
  delete from public.attendance_requests where organization_id = org;
  delete from public.attendance_corrections where organization_id = org;
  delete from public.attendance_policies where organization_id = org;
  insert into public.attendance_policies
    (organization_id,effective_on,approved_by,work_start,work_end,break_windows,weekends,holidays,tracked_users,geofence,retention_days,kpi_rules)
    values (org,(now() at time zone 'Asia/Ulaanbaatar')::date - 1,reviewer,'10:00','19:00',
      '[{"start":"13:00","end":"14:00"}]'::jsonb,array[0,6],
      array[(now() at time zone 'Asia/Ulaanbaatar')::date + 5],array[staff],
      '{"latitude":47.92,"longitude":106.91,"radius_m":150,"max_accuracy_m":50}',null,
      '{"overduePenalty":4,"positiveImpact":7,"negativeImpact":-3,"lateBlockMinutes":10,"latePenalty":-5,
        "absencePenalty":-50,"weekendWorkBonus":10,"holidayWorkBonus":15,"overtimeBonusPerHour":5,
        "flexibleShiftEnabled":true,"flexibleShiftNeutralizeLate":false}');
end;
$attendance_fixture$;

-- Notification history is not seeded. Clear it so notifications left by earlier
-- runs cannot push the seeded notification out of rpc_notification_summary's
-- newest-50 window.
delete from public.notifications
where recipient_id in (
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005'
);

insert into public.notifications (id, recipient_id, kind, message, url, read_at)
values (
  '48100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003',
  'assignment', 'E2E workspace notification', '/projects/33333333-3333-4333-8333-333333333333', null
)
on conflict (id) do update set read_at = null;

commit;
