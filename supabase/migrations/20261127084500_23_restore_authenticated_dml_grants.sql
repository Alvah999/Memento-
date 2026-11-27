-- Restore authenticated DML grants required by SPA mutations.
-- Migration 20 granted SELECT only; PostgREST then denied INSERT/UPDATE (42501).
-- RLS policies remain the authorization boundary.

-- Core writable tables (policies already define who may mutate)
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.project_members to authenticated;
grant select, insert, update, delete on public.project_finances to authenticated;
grant select, insert, update, delete on public.brand_members to authenticated;
grant select, insert, update, delete on public.client_brands to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.task_contributors to authenticated;
grant select, insert, update, delete on public.checklist_items to authenticated;
grant select, insert, update, delete on public.comments to authenticated;
grant select, insert, update, delete on public.approvals to authenticated;
grant select, insert, update on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert, update, delete on public.read_cursors to authenticated;
grant insert, update, delete on public.calendar_events to authenticated;
grant select, update on public.notifications to authenticated;
grant insert, update, delete on public.attachments to authenticated;
grant insert, delete on public.attachment_shares to authenticated;
grant insert, update, delete on public.file_blobs to authenticated;
grant select, insert, update on public.registration_requests to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.memberships to authenticated;
grant select on public.organizations to authenticated;
grant select, insert, update on public.employee_profiles to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, insert, update, delete on public.team_members to authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select on public.holidays to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant select, insert, update on public.client_feedback to authenticated;
grant select on public.ledger_entries to authenticated;

-- brands: keep contact PII column-select restricted; allow insert of create payload columns
grant insert (
  id, organization_id, name, description, status, color,
  client_name, contact_email, contact_phone,
  primary_manager_id, created_by_id, created_at, updated_at
) on table public.brands to authenticated;

-- Reaffirm non-PII select (idempotent)
grant select (
  id, organization_id, name, description, status, color,
  primary_manager_id, created_by_id, created_at, updated_at
) on table public.brands to authenticated;

-- Never grant table writes to anon
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
