-- Link chat messages to Materials attachments.
-- DOWN: alter table public.messages drop column if exists attachment_id;

alter table public.messages
  add column if not exists attachment_id uuid references public.attachments (id) on delete set null;

create index if not exists messages_attachment_idx on public.messages (attachment_id)
  where attachment_id is not null;
