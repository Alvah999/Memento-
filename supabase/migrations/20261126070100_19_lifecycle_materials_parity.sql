-- UP: Phase 4 parity — task/project lifecycle RPCs, materials dedup, registration
--      decide, search, notification summary, MNT integer ledger, workload RPC.
-- LOCAL / staging only. Do NOT apply to Seoul production without explicit approval.
-- DOWN: drop new RPCs/tables/policies; restore projects_enforce_mutations without bypass.

-- ---------------------------------------------------------------------------
-- Project mutation bypass (SECURITY DEFINER RPCs only)
-- ---------------------------------------------------------------------------

create or replace function public.projects_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bypass text := coalesce(current_setting('app.project_rpc', true), '');
begin
  if bypass = '1' then
    return new;
  end if;
  if new.brand_id is distinct from old.brand_id
     or new.organization_id is distinct from old.organization_id
     or new.status is distinct from old.status
     or new.completed_at is distinct from old.completed_at
     or new.archived is distinct from old.archived
     or new.primary_manager_id is distinct from old.primary_manager_id
     or new.created_by_id is distinct from old.created_by_id
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- File blobs — org-scoped content-hash dedup (Django FileBlob parity)
-- ---------------------------------------------------------------------------

create table if not exists public.file_blobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  content_sha256 text not null,
  size bigint not null default 0,
  storage_path text not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (organization_id, content_sha256)
);

create index if not exists file_blobs_org_idx on public.file_blobs (organization_id);

alter table public.attachments
  add column if not exists blob_id uuid references public.file_blobs (id) on delete restrict;

alter table public.attachments
  add column if not exists content_sha256 text;

create index if not exists attachments_blob_idx on public.attachments (blob_id);
create index if not exists attachments_org_created_idx
  on public.attachments (organization_id, created_at desc);

alter table public.file_blobs enable row level security;

drop policy if exists file_blobs_select on public.file_blobs;
create policy file_blobs_select on public.file_blobs for select to authenticated
  using (organization_id = public.current_org_id() and public.is_internal());

-- No direct INSERT/UPDATE/DELETE for authenticated — only via RPCs.

-- ---------------------------------------------------------------------------
-- MNT whole amounts on ledger (Phase 2 finance parity)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_post_ledger(
  p_project_id uuid,
  p_kind public.ledger_kind,
  p_amount numeric,
  p_happened_on date,
  p_category text default '',
  p_note text default '',
  p_idempotency_key text default null
)
returns public.ledger_entries
language plpgsql security definer set search_path = public as $$
declare
  row public.ledger_entries;
  amt numeric;
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind not in ('payment', 'expense') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 0 or p_amount <> trunc(p_amount) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  amt := trunc(p_amount);
  if not exists (
    select 1 from public.projects p
    where p.id = p_project_id
      and p.organization_id = public.current_org_id()
      and coalesce(p.archived, false) = false
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_kind = 'payment' and amt > public.project_receivable(p_project_id) then
    raise exception 'overpay' using errcode = '22023';
  end if;
  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into row from public.ledger_entries
    where project_id = p_project_id and idempotency_key = p_idempotency_key;
    if found then
      return row;
    end if;
  end if;
  insert into public.ledger_entries (
    project_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id
  ) values (
    p_project_id, p_kind, amt, p_happened_on, coalesce(p_category, ''),
    coalesce(p_note, ''), nullif(p_idempotency_key, ''), auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Task lifecycle
-- ---------------------------------------------------------------------------

create or replace function public.rpc_task_start(p_task_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if public.current_role() = 'employee' and not public.is_task_assignee(t.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status not in ('todo', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'in_progress' where id = t.id;
  return jsonb_build_object('id', t.id, 'status', 'in_progress');
end;
$$;

create or replace function public.rpc_task_submit_review(p_task_id uuid, p_comment text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  a public.approvals;
  mgr uuid;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.is_task_assignee(t.id) and not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status not in ('in_progress', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.checklist_items c
    where c.task_id = t.id and c.required and not c.is_done
  ) then
    raise exception 'checklist' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks s
    where s.parent_id = t.id and coalesce(s.archived, false) = false and s.status <> 'done'
  ) then
    raise exception 'subtasks' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.approvals x where x.task_id = t.id and x.status = 'pending') then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  perform set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'in_review' where id = t.id;
  insert into public.approvals (task_id, requested_by_id, comment, status)
  values (t.id, auth.uid(), coalesce(trim(p_comment), ''), 'pending')
  returning * into a;

  select primary_manager_id into mgr from public.projects where id = t.project_id;
  if mgr is not null then
    if not exists (
      select 1 from public.notifications n where n.dedup_key = 'review:' || a.id::text
    ) then
      insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (
        mgr,
        'approval',
        format('«%s» хяналтад ирлээ.', t.title),
        '/approvals',
        'review:' || a.id::text
      );
    end if;
  end if;

  return jsonb_build_object('id', t.id, 'status', 'in_review', 'approval_id', a.id);
exception
  when unique_violation then
    raise exception 'conflict' using errcode = 'P0001';
end;
$$;

create or replace function public.rpc_create_task(
  p_project_id uuid,
  p_title text,
  p_due_date date,
  p_assignee_id uuid,
  p_description text default '',
  p_priority text default 'medium',
  p_start_date date default null,
  p_estimated_hours numeric default 0
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
  t public.tasks;
  hours numeric := coalesce(p_estimated_hours, 0);
begin
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_title, '')) = '' or p_due_date is null or p_assignee_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = p.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;
  if hours < 0 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_due_date < p.start_date then
    raise exception 'validation' using errcode = '22023';
  end if;

  insert into public.tasks (
    project_id, title, description, priority, start_date, due_date,
    estimated_hours, primary_assignee_id, created_by_id, status
  ) values (
    p.id,
    trim(p_title),
    coalesce(p_description, ''),
    coalesce(nullif(p_priority, ''), 'medium')::public.priority_level,
    coalesce(p_start_date, p.start_date),
    p_due_date,
    hours,
    p_assignee_id,
    auth.uid(),
    'todo'
  )
  returning * into t;

  if not exists (
    select 1 from public.notifications n where n.dedup_key = 'assign:' || t.id::text
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_assignee_id,
      'assignment',
      format('Танд «%s» ажил оноогдлоо.', t.title),
      '/tasks?task=' || t.id::text,
      'assign:' || t.id::text
    );
  end if;

  return jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status);
end;
$$;

-- ---------------------------------------------------------------------------
-- Project lifecycle (Phase 2 rules)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_project_start(p_project_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
begin
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'planned' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'in_progress' where id = p.id;
  return jsonb_build_object('id', p.id, 'status', 'in_progress');
end;
$$;

create or replace function public.rpc_project_complete(p_project_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
begin
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'in_progress' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks t
    where t.project_id = p.id
      and t.parent_id is null
      and coalesce(t.archived, false) = false
      and t.status <> 'done'
  ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.approvals a
    join public.tasks t on t.id = a.task_id
    where t.project_id = p.id and a.status = 'pending'
  ) then
    raise exception 'pending_approval' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'done', completed_at = timezone('utc', now())
    where id = p.id;
  return jsonb_build_object('id', p.id, 'status', 'done');
end;
$$;

create or replace function public.rpc_project_archive(p_project_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
begin
  if public.current_role() not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'done' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if public.project_receivable(p.id) > 0 then
    raise exception 'receivable' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set archived = true where id = p.id;
  return jsonb_build_object('id', p.id, 'archived', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Materials: create attachment metadata (+ optional blob reuse)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_create_attachment(
  p_name text,
  p_content_sha256 text,
  p_size bigint,
  p_mime text default '',
  p_project_id uuid default null,
  p_task_id uuid default null,
  p_ext text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.current_org_id();
  proj uuid := p_project_id;
  brand uuid;
  blob public.file_blobs;
  att public.attachments;
  path text;
  digest text := lower(trim(coalesce(p_content_sha256, '')));
  upload_required boolean := true;
  free_cap bigint := 1073741824; -- 1 GiB Supabase Free
  physical bigint;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if org is null then
    raise exception 'no_organization' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_name, '')) = '' or digest !~ '^[0-9a-f]{64}$' then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_size is null or p_size < 0 or p_size > 52428800 then
    raise exception 'too_large' using errcode = '22023';
  end if;

  if p_task_id is not null then
    select project_id into proj from public.tasks
    where id = p_task_id and public.can_view_project(project_id);
    if proj is null then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  elsif proj is not null and not public.can_view_project(proj) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if proj is not null then
    select brand_id into brand from public.projects where id = proj;
  end if;

  select * into blob
  from public.file_blobs
  where organization_id = org and content_sha256 = digest
  for update;

  if found then
    upload_required := false;
    path := blob.storage_path;
  else
    select coalesce(sum(size), 0) into physical
    from public.file_blobs where organization_id = org;
    if physical + p_size > free_cap then
      raise exception 'storage_quota' using errcode = 'P0001';
    end if;
    -- Placeholder path uses new attachment id after insert; temporary blob path uses digest.
    path := org::text || '/pending/' || digest || coalesce(nullif('.' || trim(p_ext), '.'), '');
  end if;

  insert into public.attachments (
    organization_id, brand_id, project_id, task_id, name, kind,
    storage_path, mime, size, uploaded_by_id, content_sha256, blob_id
  ) values (
    org, brand, proj, p_task_id, trim(p_name), 'file',
    coalesce(blob.storage_path, path), coalesce(p_mime, ''), p_size, auth.uid(), digest, blob.id
  )
  returning * into att;

  if blob.id is null then
    path := org::text || '/' || att.id::text || '/' || digest || coalesce(nullif('.' || trim(p_ext), '.'), '');
    insert into public.file_blobs (organization_id, content_sha256, size, storage_path)
    values (org, digest, p_size, path)
    on conflict (organization_id, content_sha256) do update
      set size = excluded.size
    returning * into blob;
    update public.attachments
      set blob_id = blob.id, storage_path = blob.storage_path
      where id = att.id
    returning * into att;
    upload_required := true;
  else
    update public.attachments
      set blob_id = blob.id, storage_path = blob.storage_path
      where id = att.id
    returning * into att;
  end if;

  return jsonb_build_object(
    'id', att.id,
    'name', att.name,
    'size', att.size,
    'mime', att.mime,
    'kind', att.kind,
    'storage_path', att.storage_path,
    'upload_required', upload_required,
    'deduped', not upload_required
  );
end;
$$;

create or replace function public.rpc_create_external_link(
  p_name text,
  p_url text,
  p_project_id uuid default null,
  p_brand_id uuid default null,
  p_description text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.current_org_id();
  att public.attachments;
  brand uuid := p_brand_id;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if trim(coalesce(p_name, '')) = '' or p_url !~* '^https://' then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_project_id is not null and not public.can_view_project(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if brand is null and p_project_id is not null then
    select brand_id into brand from public.projects where id = p_project_id;
  end if;
  insert into public.attachments (
    organization_id, brand_id, project_id, name, kind, external_url, description, uploaded_by_id
  ) values (
    org, brand, p_project_id, trim(p_name), 'link', trim(p_url), coalesce(p_description, ''), auth.uid()
  )
  returning * into att;
  return jsonb_build_object('id', att.id, 'name', att.name, 'kind', att.kind);
end;
$$;

create or replace function public.rpc_share_attachment(p_attachment_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_read_attachment(p_attachment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.attachment_shares (attachment_id, user_id)
  values (p_attachment_id, p_user_id)
  on conflict do nothing;
end;
$$;

-- Soft-delete attachment without removing shared blobs still referenced.
create or replace function public.rpc_delete_attachment(p_attachment_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  att public.attachments;
  refs int;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into att from public.attachments where id = p_attachment_id for update;
  if not found or att.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if att.uploaded_by_id <> auth.uid() and not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.attachments set archived = true where id = att.id;
  if att.blob_id is not null then
    select count(*) into refs
    from public.attachments
    where blob_id = att.blob_id and coalesce(archived, false) = false;
    -- Blob row retained while any live attachment references it.
    if refs = 0 then
      -- Leave blob row; storage GC is operational, not automatic delete here.
      null;
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Registration decide (super_admin)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_registration_decide(
  p_request_id uuid,
  p_action text,
  p_role text default 'employee',
  p_reason text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.registration_requests;
  org uuid := public.current_org_id();
begin
  if public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action not in ('approve', 'reject') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select * into r from public.registration_requests where id = p_request_id for update;
  if not found or r.organization_id <> org then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;
  if p_action = 'approve' then
    if p_role not in ('employee', 'manager', 'ceo', 'client') then
      raise exception 'validation' using errcode = '22023';
    end if;
    update public.registration_requests
      set status = 'approved',
          assigned_role = p_role::public.org_role,
          decided_at = timezone('utc', now()),
          decided_by = auth.uid()
      where id = r.id;
    insert into public.memberships (user_id, organization_id, role)
    values (r.user_id, org, p_role::public.org_role)
    on conflict (user_id, organization_id) do update set role = excluded.role;
    return jsonb_build_object('id', r.id, 'status', 'approved', 'role', p_role);
  end if;
  update public.registration_requests
    set status = 'rejected',
        reason = coalesce(nullif(trim(p_reason), ''), 'Татгалзсан'),
        decided_at = timezone('utc', now()),
        decided_by = auth.uid()
    where id = r.id;
  return jsonb_build_object('id', r.id, 'status', 'rejected');
end;
$$;

-- ---------------------------------------------------------------------------
-- Search + notification summary
-- ---------------------------------------------------------------------------

create or replace function public.rpc_search(p_q text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := trim(coalesce(p_q, ''));
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(q) < 2 then
    return jsonb_build_object('brands', '[]'::jsonb, 'projects', '[]'::jsonb, 'tasks', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name))
      from (
        select id, name from public.brands
        where organization_id = public.current_org_id()
          and name ilike '%' || q || '%'
        order by name limit 20
      ) b
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name))
      from (
        select id, name from public.projects
        where organization_id = public.current_org_id()
          and public.can_view_project(id)
          and name ilike '%' || q || '%'
        order by name limit 20
      ) p
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.title))
      from (
        select id, title from public.tasks
        where public.can_view_project(project_id)
          and coalesce(archived, false) = false
          and title ilike '%' || q || '%'
        order by due_date limit 20
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.rpc_notification_summary()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  unread_count bigint;
  rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select count(*) into unread_count
  from public.notifications
  where recipient_id = auth.uid() and read_at is null;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) into rows
  from (
    select id, kind, message, url, read_at, created_at
    from public.notifications
    where recipient_id = auth.uid()
    order by created_at desc
    limit 50
  ) x;

  return jsonb_build_object('unread', unread_count, 'results', rows);
end;
$$;

-- ---------------------------------------------------------------------------
-- Workload (simplified Phase 2 rules: hours once per task per bucket)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_workload(
  p_granularity text default 'month',
  p_anchor date default (timezone('Asia/Ulaanbaatar', now()))::date,
  p_brand text default null
)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g text := coalesce(nullif(p_granularity, ''), 'month');
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if g not in ('day', 'week', 'month', 'year') then
    raise exception 'validation' using errcode = '22023';
  end if;

  return (
    with people as (
      select
        p.id,
        trim(both from concat(p.first_name, ' ', p.last_name)) as name,
        p.email,
        coalesce(d.name, '') as department,
        coalesce(ep.weekly_hours, 0)::numeric as weekly_hours
      from public.profiles p
      join public.memberships m on m.user_id = p.id
      left join public.employee_profiles ep on ep.user_id = p.id
      left join public.departments d on d.id = ep.department_id
      where m.organization_id = public.current_org_id()
        and m.role in ('employee', 'manager', 'ceo', 'super_admin')
    ),
    scoped_tasks as (
      select
        t.id,
        t.primary_assignee_id as user_id,
        t.project_id,
        t.status,
        t.start_date,
        t.due_date,
        coalesce(t.estimated_hours, 0)::numeric as hours,
        pr.name as project_name,
        b.name as brand_name
      from public.tasks t
      join public.projects pr on pr.id = t.project_id
      join public.brands b on b.id = pr.brand_id
      where t.parent_id is null
        and coalesce(t.archived, false) = false
        and coalesce(pr.archived, false) = false
        and t.status in ('todo', 'in_progress', 'in_review', 'revision')
        and public.can_view_project(t.project_id)
        and (p_brand is null or p_brand = '' or b.name = p_brand)
    ),
    -- Count each task once into the due-date bucket (Phase 2: once per task per bucket).
    task_buckets as (
      select
        st.*,
        case
          when g = 'day' then st.due_date
          when g = 'week' then (st.due_date - ((extract(isodow from st.due_date)::int - 1) || ' days')::interval)::date
          when g = 'year' then make_date(extract(year from st.due_date)::int, 1, 1)
          else make_date(extract(year from st.due_date)::int, extract(month from st.due_date)::int, 1)
        end as bucket
      from scoped_tasks st
    ),
    columns as (
      select distinct bucket from task_buckets where bucket is not null
      union
      select case
        when g = 'day' then p_anchor
        when g = 'week' then (p_anchor - ((extract(isodow from p_anchor)::int - 1) || ' days')::interval)::date
        when g = 'year' then make_date(extract(year from p_anchor)::int, 1, 1)
        else make_date(extract(year from p_anchor)::int, extract(month from p_anchor)::int, 1)
      end
    ),
    row_cells as (
      select
        pe.id as person_id,
        pe.name,
        pe.email,
        pe.department,
        pe.weekly_hours,
        c.bucket::text as col_key,
        count(distinct tb.id)::int as tasks,
        count(distinct tb.project_id)::int as projects,
        sum(tb.hours)::numeric as effort_hours
      from people pe
      cross join columns c
      left join task_buckets tb
        on tb.user_id = pe.id and tb.bucket = c.bucket
      group by pe.id, pe.name, pe.email, pe.department, pe.weekly_hours, c.bucket
    ),
    row_json as (
      select
        person_id,
        name,
        email,
        department,
        weekly_hours,
        jsonb_agg(
          jsonb_build_object(
            'key', col_key,
            'projects', projects,
            'tasks', tasks,
            'effort_hours', coalesce(effort_hours, 0)::text,
            'workload_percent', case
              when weekly_hours <= 0 then null
              when g = 'month' then round((coalesce(effort_hours, 0) / (weekly_hours * 4)) * 100)
              when g = 'week' then round((coalesce(effort_hours, 0) / weekly_hours) * 100)
              when g = 'day' then round((coalesce(effort_hours, 0) / (weekly_hours / 5)) * 100)
              else round((coalesce(effort_hours, 0) / (weekly_hours * 52)) * 100)
            end,
            'density', least(3, coalesce(tasks, 0)),
            'flags', case
              when weekly_hours > 0
                and (
                  case
                    when g = 'month' then (coalesce(effort_hours, 0) / (weekly_hours * 4)) * 100
                    when g = 'week' then (coalesce(effort_hours, 0) / weekly_hours) * 100
                    when g = 'day' then (coalesce(effort_hours, 0) / nullif(weekly_hours / 5, 0)) * 100
                    else (coalesce(effort_hours, 0) / (weekly_hours * 52)) * 100
                  end
                ) > 100
              then jsonb_build_array('capacity_overload')
              else '[]'::jsonb
            end
          )
          order by col_key
        ) as cells,
        sum(coalesce(effort_hours, 0)) as total_hours,
        sum(coalesce(tasks, 0)) as total_tasks,
        sum(coalesce(projects, 0)) as total_projects
      from row_cells
      group by person_id, name, email, department, weekly_hours
    )
    select jsonb_build_object(
      'granularity', g,
      'columns', coalesce((select jsonb_agg(bucket::text order by bucket) from columns), '[]'::jsonb),
      'legend', jsonb_build_array(
        jsonb_build_object('id', 'capacity_overload', 'label', 'Ачаалал хэтэрсэн')
      ),
      'summary', jsonb_build_object(
        'people', (select count(*) from people),
        'conflict_people', 0,
        'overload_people', (
          select count(*) from row_json r
          where exists (
            select 1 from jsonb_array_elements(r.cells) c
            where (c->>'workload_percent')::numeric > 100
          )
        ),
        'conflicts', 0
      ),
      'rows', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'person', jsonb_build_object(
              'id', person_id,
              'name', name,
              'email', email,
              'department', department,
              'weekly_hours', weekly_hours
            ),
            'totals', jsonb_build_object(
              'projects', total_projects,
              'tasks', total_tasks,
              'effort_hours', total_hours::text,
              'workload_percent', case
                when weekly_hours <= 0 then null
                else round((total_hours / nullif(weekly_hours * 4, 0)) * 100)
              end
            ),
            'cells', cells
          )
          order by name
        )
        from row_json
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (authenticated only; never anon)
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'rpc_task_start(uuid)',
    'rpc_task_submit_review(uuid, text)',
    'rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)',
    'rpc_project_start(uuid)',
    'rpc_project_complete(uuid)',
    'rpc_project_archive(uuid)',
    'rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)',
    'rpc_create_external_link(text, text, uuid, uuid, text)',
    'rpc_share_attachment(uuid, uuid)',
    'rpc_delete_attachment(uuid)',
    'rpc_registration_decide(uuid, text, text, text)',
    'rpc_search(text)',
    'rpc_notification_summary()',
    'rpc_workload(text, date, text)'
  ]
  loop
    execute format('revoke all on function public.%s from public', fn);
    execute format('revoke all on function public.%s from anon', fn);
    execute format('grant execute on function public.%s to authenticated', fn);
  end loop;
end $$;
