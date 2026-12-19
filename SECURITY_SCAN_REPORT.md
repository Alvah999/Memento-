# Supabase SQL security audit — Memento-

- **HEAD:** `7f64616be91526353ccf38f57bab7e214a461386`
- **Scope:** NEW exploitable Supabase SQL issues (RLS, RPCs, GRANTs, storage). Focus: migrations 20261209–20261214, SECURITY DEFINER + `GRANT EXECUTE` to `authenticated`, device trust, chat participants, attendance/KPI/equipment, expense/budget, admin registration enrollment, storage, search/trash, super_admin inheritance, password-reset RPCs.
- **Run:** `bc-2cb0bbe6-3b5e-56f6-bd7a-80ba711a15a4`
- **Date (UTC):** 2026-12-19

## Verdict

**2 NEW findings (1 HIGH, 1 MEDIUM).** Prior-listed items are not re-reported (status notes only).

Finding #33 (`workspace_session_allowed` TOTP-exists bypass) claimed privileged mutations stay behind `require_privileged_mfa()`. That is **not true** for `rpc_admin_set_membership` status changes or `rpc_admin_table_delete` — those use bare `admin_require_super()` after later recreates.

---

## NEW-1 — HIGH — Super Admin can suspend/deactivate members without MFA step-up

**Location:** `supabase/migrations/20261214090000_auth_approve_first_device_trust.sql` (`rpc_admin_set_membership`)

### Attack chain

1. **Who:** Attacker with a Super Admin password (or any SA AAL1 JWT) after the SA has enrolled TOTP.
2. **What they control:** GoTrue password-grant AAL1 access token; no TOTP completion; no device-trust cookie.
3. **How they reach the code:** `POST /rest/v1/rpc/rpc_admin_set_membership` with `p_user_id=<ceo|manager|employee>`, `p_role=<unchanged role>`, `p_status='suspended'|'deactivated'`.
4. **Why it works:**
   - `workspace_session_allowed()` returns true when a verified TOTP factor exists (known #33), so `current_membership()` / `current_role()` resolve to `super_admin`.
   - Latest `rpc_admin_set_membership` calls only `admin_require_super()` (role check).
   - `require_fresh_mfa(600)` runs **only** on role changes / privileged reactivation — not on same-role suspend/deactivate.
5. **What they gain:** Immediate lockout of CEO/managers/employees (DoS of approvals, finance, brand ops) without defeating MFA. Escalation to role changes still needs fresh MFA.

### Evidence

```517:561:supabase/migrations/20261214090000_auth_approve_first_device_trust.sql
create or replace function public.rpc_admin_set_membership(
  p_user_id uuid,
  p_role text,
  p_status text
)
...
  perform public.admin_require_super();
...
  -- Privilege escalation / role changes require fresh MFA (not device trust alone).
  if p_role is distinct from prev_role
     or (prev_status is distinct from 'active' and p_status = 'active' and p_role in ('super_admin', 'ceo', 'manager'))
     or (p_role in ('super_admin', 'ceo') and p_role is distinct from prev_role) then
    perform public.require_fresh_mfa(600);
  end if;
```

Contrast: migration 58 forced `admin_require_super_mfa()` on this RPC; 14090000 recreated it without that gate for status-only changes.

### Remediation

Call `admin_require_super_mfa()` / `require_privileged_mfa()` for **all** membership status mutations (suspend/deactivate/restore), not only role escalations. Keep `require_fresh_mfa` for privilege escalation.

---

## NEW-2 — MEDIUM — `rpc_admin_table_delete` lost MFA after recreate

**Location:** `supabase/migrations/20261210144726_workspace_navigation_trash_and_search.sql`

### Attack chain

1. **Who:** Same SA AAL1 attacker as NEW-1 (TOTP enrolled, #33).
2. **What they control:** SA AAL1 JWT.
3. **How:** `rpc_admin_table_delete('notifications'|'holidays', id, 'DELETE')`.
4. **Why:** Function recreated with only `admin_require_super()` after migration 58 had rewritten it to `admin_require_super_mfa()`.
5. **Gain:** Delete org holidays (attendance/KPI calendar impact) or any org member’s notifications (hide security/approval alerts) without MFA.

### Evidence

```131:148:supabase/migrations/20261210144726_workspace_navigation_trash_and_search.sql
create or replace function public.rpc_admin_table_delete(p_table text, p_id uuid, p_confirm text default '')
...
begin
  perform public.admin_require_super();
  if coalesce(p_confirm, '') <> 'DELETE' then
    raise exception 'confirmation_required' using errcode = 'P0001';
  end if;
  if tbl = 'holidays' then
    delete from public.holidays where id = p_id and organization_id = org;
  elsif tbl = 'notifications' then
    delete from public.notifications n using public.memberships m
    where n.id = p_id and n.recipient_id = m.user_id and m.organization_id = org;
```

### Remediation

Restore `perform public.admin_require_super_mfa();` (or `require_privileged_mfa` + super role) on recreate.

---

## Prior items (status only — not re-reported)

| Item | Status at HEAD |
|------|----------------|
| brand_members self-insert for managers | **Still present** (`24_mutation_policies…` insert policy) |
| rpc_post_ledger unscoped | **Remediated** earlier — latest body requires `can_view_project` + MFA (`10141237`) |
| rpc_share_attachment / rpc_delete_attachment | Share still mig 19; delete gated by trash helpers + MFA (`10144726`) — prior share/delete issues remain as previously filed |
| rpc_search plant-on-other-brands | **Remediated** — latest `rpc_search` is `SECURITY INVOKER` (`10144726`) |
| rpc_registration_decide skips MFA | **Remediated** — uses `admin_require_super_mfa` (`61`); note: `admin_require_super_mfa` now accepts 7-day device trust |
| project_members insert clients | **Remediated** — `can_add_project_member` rejects clients |
| rpc_create_brand manager-only | **Remediated** — SA/CEO only (`10144726`) |
| file_blobs org-wide metadata | Still as previously filed (metadata-only) |
| rpc_create_attachment/external_link null project | Still as previously filed (mig 19 bodies) |
| calendar project-less events | Create still allows null project; mutate/delete organizer/SA/CEO (`14120000`) |
| tasks_insert arbitrary status | Brand gates added in later task migrations — treat prior filing as historical |
| rpc_create_external_link brand mismatch | Still as previously filed unless superseded (no later replace found) |
| organizations SELECT for clients | Still as previously filed |
| projects_insert lifecycle bypass | RPC-only path (`77`/`84`) |
| rpc_workload org-wide emails | Still as previously filed |
| rpc_process_task_recurrences / rpc_notify_overdue_tasks | **Remediated** — `service_role` only (`14120000`) |
| task_dependencies SELECT | **Remediated** — `can_view_project` (`14120000`) |
| workspace_session_allowed TOTP bypass (#33) | **Still present** — enables NEW-1/NEW-2 |
| profiles_select_self employee org-wide PII (#34) | **Still present** |

---

## Checked and rejected (no NEW MEDIUM+)

| Area | Result |
|------|--------|
| Device trust register/bind/status/revoke | Register requires `require_fresh_mfa(600)`; bind is same-user hash+rotate, no expiry extend; table revoked from authenticated |
| `require_privileged_mfa` / `require_fresh_mfa` | Trust vs fresh separation intentional; registration-decide uses privileged (trust OK) |
| Password reset | Edge `admin-user-ops` checks JWT + `require_privileged_mfa` + SA; RPC `reset_password` only queues notify |
| Chat participants (`13121000`) | Candidates/create/set scoped to `chat_brand_people`; participants table revoked; SA non-participant cannot read (smoke test) |
| `rpc_send_chat_message` | Project-only + `is_internal`; DM/group send path incomplete (feature gap, not authz bypass) |
| Search / trash | Search INVOKER+RLS; trash RPCs MFA + `can_manage_material_trash` |
| Storage materials / finance-evidence | materials ACL via `can_read_attachment`; finance-evidence `workspace_receipt_access` + aal2 |
| Attendance / KPI / equipment | Org-wide manager review by design; KPI team CEO/SA+MFA; equipment brand-scoped |
| Expense / budget | General expense manager+MFA; intake expense_budget validated; ledger RLS still project-scoped (general via DEFINER RPC) |
| Super Admin inheritance | Intentional CEO/manager capability inheritance; self-approval blocked on attendance |
| Admin enrollment board | Informational `approval_ready`; decide still requires SA+privileged MFA — missing email_confirmed **server** check considered for filing but needs SA to approve `email_pending` (UI already signals); not filed as standalone MEDIUM without a non-SA attacker path under `enable_confirmations=true` |
| Cron RPCs | Revoked from authenticated |
| `rpc_create_brand` | SA/CEO + privileged MFA |

---

## Notes

- Production apply of post-`_85_` batches was not probed live in this run.
- No Slack posting in this automation configuration.
