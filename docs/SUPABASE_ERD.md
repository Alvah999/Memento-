# Logical ERD (Supabase-first)

## Identity

```
auth.users 1──1 profiles
profiles 1──* memberships *──1 organizations
organizations 1──* registration_requests
```

## Org structure

```
organizations
  ├── departments ── teams ── team_members
  ├── employee_profiles
  ├── brands ── brand_members
  │              └── client_brands
  ├── projects ── project_members
  │      ├── project_finances (1:1)
  │      ├── ledger_entries
  │      ├── conversations ── messages
  │      │                    └── read_cursors
  │      └── tasks ── checklist_items
  │             ├── comments
  │             ├── approvals
  │             ├── task_contributors
  │             └── (parent) tasks
  ├── attachments ── attachment_shares
  │                    └── client_feedback
  ├── calendar_events
  ├── holidays
  ├── notifications (recipient = profiles)
  ├── audit_logs
  └── backup_records
```

## Keys & money

- All entity PKs: `UUID` (`gen_random_uuid()`).
- FKs: `ON DELETE` mirrors current Django (restrict/cascade as in `20261124_02`).
- `project_finances.contract_amount`, `ledger_entries.amount`: **`NUMERIC(18,2)`**.
- Partial unique: one `pending` approval per task; ledger idempotency `(project_id, idempotency_key)`.

## Gaps vs Django Singapore dump

| Column | Django | Seoul target |
|--------|--------|--------------|
| Ledger / contract amounts | `numeric(14,0)` | `numeric(18,2)` |
| User PK | `accounts_user.id` | `auth.users.id` / `profiles.id` |
| Attachment file | filesystem | `storage_path` + bucket |
