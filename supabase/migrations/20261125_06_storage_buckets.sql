-- UP: private storage buckets for materials and backups
-- DOWN: delete from storage.buckets where id in (...)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('materials', 'materials', false, 52428800, null),
  ('backups', 'backups', false, 104857600, null)
on conflict (id) do nothing;

-- Path convention: {organization_id}/{attachment_id}/{filename}
create policy materials_read on storage.objects for select to authenticated
  using (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = public.current_org_id()::text
  );

create policy materials_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and public.is_manager()
  );

create policy backups_read on storage.objects for select to authenticated
  using (
    bucket_id = 'backups'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and public.current_role() = 'super_admin'
  );

create policy backups_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'backups'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and public.current_role() = 'super_admin'
  );
