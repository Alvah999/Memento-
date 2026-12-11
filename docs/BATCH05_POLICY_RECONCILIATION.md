# Batch 05 — Owner policy reconciliation

Status: **documentation-only reconciliation.** No schema, RLS, RPC, frontend or test file is
changed by this batch. Every conflict below is recorded for a later implementation batch; the
current code continues to behave as it does today.

Sources inspected: `docs/DECISIONS.md`, `docs/PROGRESS.md`,
`docs/PRODUCTION_RELEASE_APPROVAL.md`, `docs/REQUIREMENTS_TRACEABILITY.md`,
`supabase/migrations/`, `supabase/tests/`, `frontend/src/pages/`, `frontend/src/lib/`,
`frontend/tests/e2e/`.

## 1. Approved policies (owner, Batch 05)

| # | Policy | Approved value |
|---|--------|----------------|
| P1 | Attendance cohort | Employee, Manager and CEO are tracked. |
| P2 | Schedule | Monday–Friday 10:00–19:00; break 13:00–14:00; Asia/Ulaanbaatar. |
| P3 | Holidays | Mongolian public holidays plus custom company holidays. |
| P4 | Overtime | Manager-approved. |
| P5 | Geolocation | Office check-in/out only, using Ventura's verified geofence functionality. |
| P6 | Raw coordinates | Discard after verification. |
| P7 | Location failure | Allow attendance and flag for review. |
| P8 | Attendance correction approval | CEO only. |
| P9 | Leave / WFH / business trips | Manager review, CEO final approval. |
| P10 | KPI formulas | Verified Ventura formulas. |
| P11 | KPI team visibility | CEO and Super Admin only; employees see personal results. |
| P12 | Historical KPI | Frozen with audited corrections. |
| P13 | Purchase approval | CEO directly approves every request; no Manager forwarding. |
| P14 | Receipt verification | Managers may verify their own uploads. |
| P15 | External equipment rentals | Disabled. |
| P16 | Durable vs consumable | Durable purchases enter Equipment; consumables remain expenses. |
| P17 | Abandoned unsubmitted receipts | Seven-day retention. |
| P18 | Finance placement | General expenses live inside Finance. |
| P19 | Financial evidence archive | CEO and Super Admin only, with narrowly scoped Manager access for authorized upload and verification. |
| P20 | MFA | Mandatory signup enrollment, reuse verified sessions, retain protected-action assurance. |
| P21 | UI | Current MEMENTOS design is authoritative. |

## 2. Policy-to-implementation traceability matrix

State legend — **Met**: implemented as approved. **Config**: mechanism exists but the approved
value must be published/activated by the owner. **Conflict**: current code enforces a different
rule. **Gap**: no mechanism exists. **Partial**: some of the policy is present.

| # | Where it lives now | State | Existing acceptance evidence | Batch 06 acceptance criterion |
|---|--------------------|-------|------------------------------|-------------------------------|
| P1 | `attendance_policies.tracked_users` (`20261209081223_batch3_attendance_kpi.sql:13`); `rpc_attendance_clock` rejects untracked actors with `attendance_inactive` (`20261210142625_attendance_session_break_state.sql:33-35`); `rpc_publish_attendance_policy` requires Super Admin + AAL2 | Config | `phase4_attendance_smoke.sql` covers `attendance_inactive`; no seeded policy | Published policy contains exactly Employee/Manager/CEO; Client and untracked staff denied |
| P2 | `attendance_policies.work_start/work_end/break_windows/weekends` (`20261209081223...:7-12`); break windows must sit inside the shift (`...:75-110`); RPCs use Asia/Ulaanbaatar explicitly | Config + fixture conflict | `phase4_attendance_smoke.sql` and E2E fixtures use synthetic 09:00–18:00 shifts | Published policy is Mon–Fri 10:00–19:00, break 13:00–14:00; late/break math asserted at 10:00 and 13:00 Ulaanbaatar |
| P3 | `attendance_policies.holidays date[]` (`...:12`); `kpi_attendance_days` treats `holiday` as non-working (`20261210092000_phase4_kpi_overtime_team_history.sql:34-39`) | Config + gap | Formula tests only; no calendar exists | A maintained Mongolian + company holiday calendar resolves for more than one year and is used by KPI absence math |
| P4 | `attendance_events` action `overtime_start` is self-declared (`20261210142625...:54-59`, `:86`); KPI derives minutes from the first `overtime_start` (`20261210092000...`) | **Conflict** | Overtime 90-minute day math | Overtime requires a Manager approval record before it counts; unapproved declarations do not score |
| P5 | Geofence only for `clock_in`/`clock_out` (`20261210142625...:17,73-83`); haversine + `max_accuracy_m`; radius 10–5000 validation (`20261209081223...`); Ventura reference in `REQUIREMENTS_TRACEABILITY.md` Batch 3 | Config | Geofenced clock-in/out and outside-radius denial | Published office geofence; break/WFH/trip actions never geofenced; Ventura parity re-checked |
| P6 | `attendance_locations` inserted only when `geofence` and `retention_days` are both set (`20261210142625...:87-90`); `purge_expired_attendance_locations()` + pg_cron (`20261209084136...`) | Config | "absent raw-coordinate retention" assertion | Coordinates are never persisted after verification; if retention is configured, the purge job must be active (release gate G3) |
| P7 | Out-of-radius / missing accuracy raises `attendance_location_required` or `attendance_outside` and writes nothing (`20261210142625...:73-83`); `attendance_events.location_verified` is a boolean only (`20261209081223...:28`) | **Conflict** | Denied-location assertions | A location failure still records the attendance event with a review flag; a reviewer can resolve it; no silent acceptance |
| P8 | `rpc_attendance_correction_decide` requires `attendance.review` + AAL2 and blocks self-decision (`20261210091000...:55,63`); the permission defaults `false` for every editable role (`20261210090000...:19-21`) | **Conflict** (role-bound rule absent) | Correction review and self-decision denial | Only the CEO can decide corrections, regardless of other grants; Manager denied |
| P9 | `attendance_requests` has one decision stage: `pending/approved/rejected/cancelled`, `decided_by/decided_at/decision_note` (`20261210090000...:42-50`); `rpc_attendance_request_decide` (`...:220-245`) requires `attendance.request.approve` + AAL2 and blocks self-decision | **Conflict** | Request lifecycle and self-decision denial | Manager review stage then CEO final approval, both recorded; either stage can reject; self-approval blocked |
| P10 | `ventura_task_kpi`, `ventura_attendance_kpi`, `kpi_attendance_days` (`20261209081223...`, `20261210092000...`) | Met | `batch3_workspace_smoke.sql` formula fixtures; Ventura logic audit | Re-run against the approved 10:00–19:00 policy after activation |
| P11 | `rpc_kpi_team` requires AAL2 + `kpi.team.read` (`20261210092000...:175-177`); Super Admin is implicit; every other role defaults off | **Conflict** (permission-shaped, not role-bound) | Team KPI manager access / employee denial | Only CEO and Super Admin can read team KPI; a Manager granted another permission still cannot; employees read only personal |
| P12 | Closed months insert `on conflict do nothing` and store `day_detail` (`20261210141237...:95-131`); no adjustment path | **Gap** (audited correction) | Frozen-score-across-readers scenario | A closed month stays frozen under later policy changes; any correction is an explicit, audited adjustment that records actor, reason and before/after |
| P13 | `rpc_submit_purchase` requires Employee; `can_forward` is Manager on `submitted`; `approve` requires CEO on `forwarded` (`20261209081225...:121-122,205-206`); status machine starts `submitted` (`...:17`) | **Conflict** | Employee→Manager→CEO browser case; forward/approve SQL smokes | CEO approves a `submitted` request directly; no Manager forwarding state is required; existing forward/return paths are retired or explicitly rejected |
| P14 | `verify` requires `workspace_finance_scope` (Manager/CEO/SA + project + AAL2) with no self-verification block (`20261209081225...:231-236,76-82`) | Met (already allowed) | Record→verify→post browser/SQL flow | Manager can verify a receipt they uploaded; audit records the verifier |
| P15 | `workspace_purchasing_policy.allow_external_rentals` defaults `false` (`20261209081225...:4`); UI panel hidden unless enabled; `rpc_record_external_rental` remains present behind the flag | Met by default | External rental is opt-in in `batch3_workspace_smoke.sql` | Rental surfaces and the RPC are unavailable while disabled; no policy can accidentally enable them |
| P16 | `post` inserts `equipment_assets` when `durable` and always posts a ledger expense; `durable` comes from `classifications` (`20261209081225...:237-248`) | Config | One durable asset + one ledger entry after posting | Approved classifications mark durable items into Equipment and consumables only as expenses; re-post stays idempotent |
| P17 | No expiry or cleanup for `awaiting_receipt`; evidence objects persist | **Gap** | None | Unsubmitted/abandoned receipts and their evidence are removed after seven days by an audited, idempotent job |
| P18 | `ledger_entries` and `rpc_post_ledger` require a project (`20261210141237...:1-52`); `Finance.tsx` shows project balances and payment/expense forms only | **Conflict** | Project income/expense cases | General (non-project) expenses are created and listed inside Finance with the same authorization, audit and reversal rules |
| P19 | `finance-evidence` is private; `workspace_receipt_access` gates reads through `workspace_finance_scope`, so any Manager with project view + AAL2 can read (`20261209081225...:84-100`); write path is narrowed to the recording Manager while `awaiting_receipt` | **Conflict** (read scope too broad) | Private Storage read/upload, withheld path for employees | Archive is readable only by CEO/Super Admin; Managers can upload/verify only the receipt they are authorized for, with no general browse |
| P20 | Signup requires a verified TOTP factor before approval (`20261209071120_batch2_signup_mfa_and_task_hierarchy.sql:1-90`); `require_privileged_mfa()` checks `aal = 'aal2'` for every protected action (`20261206093000_78...`, `...79...`) | Met | `mfa-assurance-smoke.mjs`; login enroll/challenge E2E | Protected actions still reject AAL1; signup cannot be approved without enrollment; verified session reuse preserved |
| P21 | Current SPA screens under `frontend/src/pages/` and `frontend/src/App.tsx` | Met (authoritative) | Five-role browser baseline | No redesign; visual signoff (D1) remains a separate release gate |

## 3. Exact conflicts requiring code changes (not this batch)

1. **Overtime is self-declared.** `rpc_attendance_clock` accepts `overtime_start` from the
   employee with only state checks (`20261210142625...:54-59`) and `kpi_attendance_days` scores
   it directly. Approved policy requires Manager approval first.
2. **Location failure blocks attendance.** The RPC raises `attendance_location_required` /
   `attendance_outside` before inserting (`20261210142625...:73-83`), and
   `attendance_events.location_verified` is a plain boolean (`20261209081223...:28`). There is no
   "recorded, flagged for review" state.
3. **Correction approver is permission-based, not CEO-bound.** `attendance.review` can be granted
   to Manager or Employee (`20261210090000...:19-21`); `rpc_attendance_correction_decide` only
   checks the permission (`20261210091000...:55`). The CEO-only rule is not enforced.
4. **Leave/WFH/trip is single-stage.** `attendance_requests` has one `decided_by` and one status
   transition (`20261210090000...:42-50`, `:220-245`). No Manager-review → CEO-final pipeline.
5. **Purchases require Manager forwarding.** `can_forward` is Manager-only on `submitted` and
   `approve` is CEO-only on `forwarded` (`20261209081225...:121-122,205-206`). Approved policy
   removes forwarding and lets the CEO approve directly.
6. **Finance evidence reads are Manager-broad.** `workspace_receipt_access` reads through
   `workspace_finance_scope` (`20261209081225...:76-92`), so any Manager with project view and
   AAL2 can read every receipt in scope, not just upload/verify their own.
7. **General expenses have no home.** `rpc_post_ledger` requires `p_project_id`
   (`20261210141237...:1-52`) and `Finance.tsx` is project-only.
8. **Abandoned receipts never expire.** No cleanup exists for `awaiting_receipt` rows or
   `finance-evidence` objects.
9. **Team KPI is permission-shaped.** `rpc_kpi_team` checks `kpi.team.read`
   (`20261210092000...:175-177`); the CEO/SA-only rule is not structural.
10. **Historical KPI has no audited correction path.** Frozen months are insert-once with no
    adjustment or audit record (`20261210141237...:95-131`).
11. **Test fixtures encode 09:00–18:00.** SQL and E2E fixtures use synthetic hours that differ
    from the approved schedule. They are synthetic, not defaults, but Batch 06 must add coverage
    at 10:00/13:00 and must not treat the old values as policy.

## 4. Dependencies (policy activation prerequisites)

| Dependency | Why it blocks |
|------------|---------------|
| Published attendance policy | No policy is seeded. P1–P3, P5 and P10 stay dormant until `rpc_publish_attendance_policy` runs with the approved cohort, 10:00–19:00 shift, 13:00–14:00 break, weekends, holidays and geofence. |
| Geofence parameters | "Office" is approved, but latitude, longitude, radius and `max_accuracy_m` are not. Ventura's verified values must be supplied before P5/P6/P7 can be tested end to end. |
| `pg_cron` (release gate G3) | Required only if the approved policy sets `retention_days`. P6 prefers no retention, so the gate is satisfied by leaving it null. |
| Mongolian holiday calendar | P3 needs a maintained source. No calendar table or seed exists. |
| RBAC activation | `attendance.review`, `attendance.request.approve` and `kpi.team.read` default `false`; the CEO/Manager grants must be set deliberately once the role-bound rules exist. |
| Purchasing classifications | P16 depends on `classifications` mapping each category to `durable`; none is seeded. |
| Audit/adjustment mechanism | P12 needs a correction path for frozen months; none exists. |
| Seven-day retention job | P17 needs a scheduled, audited cleanup; none exists. |
| Visual signoff assets | P21 is authoritative for the UI, but final Figma exports/logo provenance (D1) remain an open release gate. |

## 5. Behaviour preserved unchanged

- Ventura task/attendance KPI formulas and their fixtures.
- Asia/Ulaanbaatar operational dates and UTC event instants.
- RLS: operational tables remain revoked from `public`/`anon`/`authenticated` and exposed only
  through `security definer` RPCs with `set search_path = ''`.
- Client workspace exclusion and Client denial in `has_permission()`.
- AAL2 enforcement on protected actions and signup TOTP enrollment.
- Private `finance-evidence` bucket, signed reads and the separation from Materials.
- Project-scoped ledger, overpay/reversal rules and idempotent posting.
- Equipment registry, bookings, exclusion constraints and version conflicts.
- Attendance request/correction idempotency, notification dedupe and self-decision blocking.
- Existing routes, navigation and current MEMENTOS visual design.

## 6. Unresolved edge cases (no rule invented)

These must be answered by the owner before Batch 06 implements the conflicting policies.

1. **CEO self-approval.** The CEO is tracked for attendance, is the sole correction approver, the
   final leave/WFH/trip approver and the direct purchase approver. Who approves the CEO's own
   correction, leave/WFH/trip and purchase? Super Admin?
2. **Manager self-review.** A Manager's own leave/WFH/trip and overtime still route through
   Manager review. Is the CEO the reviewer in that case, and does the CEO then also give final
   approval (effectively one or two steps)?
3. **Manager and CEO both role-holders.** If one person holds both roles, do Manager review and
   CEO final approval collapse to one action, or must a second person act?
4. **CEO direct purchase and the ceiling.** P13 removes Manager forwarding but the purchasing
   policy still has a `purchase_limit`. Does the limit still apply, and who handles a request
   above it when the CEO is the approver?
5. **Manager verifies own upload vs evidence archive.** P14 allows self-verification, but P19
   restricts archive reads to CEO/Super Admin. Can a Manager re-open a receipt they uploaded after
   verification, and for how long?
6. **Location failure review queue.** When attendance is allowed and flagged (P7), who reviews the
   flag, what is the SLA, and does an unresolved flag affect KPI? Is the flag per event or per day?
7. **Geofence unavailability.** If coordinates are unavailable, accuracy exceeds the limit, or the
   device denies permission (notably on clock-out), the event is allowed under P7. What evidence
   is stored, and can the flag be resolved later without rewriting the event?
8. **Geofence parameters.** Latitude, longitude, radius and `max_accuracy_m` for the office are
   not approved. Without them P5–P7 cannot be exercised.
9. **Break enforcement.** Is the 13:00–14:00 break mandatory, auto-applied, or only informational?
   What happens to an employee who works through it?
10. **Overtime approval timing.** Is approval requested before overtime starts, after it ends, or
    either? Does unapproved overtime still appear in raw hours but not in KPI?
11. **Leave/WFH/trip rejection path.** If the Manager rejects, does it end there, or can the
    employee escalate to the CEO? Can the CEO override a Manager approval?
12. **Historical KPI corrections.** Who may correct a frozen month (CEO only? CEO + Super Admin?),
    and does the correction change the original snapshot or add an audited adjustment record?
13. **Holiday maintenance.** Who owns the Mongolian + company calendar, how far ahead is it
    maintained, and what happens when a public holiday is announced late?
14. **Seven-day receipt cleanup.** Does the seven days start at approval, recording, or last
    activity? Is the request retained (without evidence) after cleanup, and can an owner override?
15. **General expense scope.** Are general expenses org-wide, brand-scoped, or both, and which
    roles may create, read and reverse them inside Finance?
16. **Evidence archive exceptions.** Beyond upload/verify, may a Manager read a receipt while a
    request is still in flight (`awaiting_receipt`) before finalization?
17. **Time zone at midnight.** Does a shift that crosses midnight, or a clock-out after midnight,
    belong to the previous work day? Current RPCs derive the work day from the event instant.
