# Batch 05 — Owner policy reconciliation

Status: **documentation-only reconciliation.** No schema, RLS, RPC, frontend or test file was
changed by this batch. Every conflict below was recorded for a later implementation batch.

> **Update 2026-12-11 — Batch 06.** The attendance subset (P1–P9, including the approved KPI
> overtime/holiday gating) is now implemented in
> `supabase/migrations/20261211090000_batch6_attendance_policy.sql`; the matrix rows below carry
> the new state, and §7 records the outcome. Team KPI (P11), purchasing, finance and
> historical-KPI conflicts remain open for a later batch.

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
| P20 | MFA | Approve-first enrollment after approval; 7-day HttpOnly device trust; fresh MFA for recovery/MFA/privilege escalation. |
| P21 | UI | Current MEMENTOS design is authoritative. |

## 2. Policy-to-implementation traceability matrix

State legend — **Met**: implemented as approved. **Config**: mechanism exists but the approved
value must be published/activated by the owner. **Conflict**: current code enforces a different
rule. **Gap**: no mechanism exists. **Partial**: some of the policy is present.

| # | Where it lives now | State | Acceptance evidence | Acceptance criterion |
|---|--------------------|-------|------------------------------|-------------------------------|
| P1 | `attendance_policies.tracked_users` (`20261209081223_batch3_attendance_kpi.sql:13`); `rpc_attendance_clock` rejects untracked actors with `attendance_inactive` (`20261210142625_attendance_session_break_state.sql:33-35`); `rpc_publish_attendance_policy` requires Super Admin + AAL2 and now rejects any tracked user outside Employee/Manager/CEO (`20261211090000...:686-691`) | **Met (Batch 06)** | `phase4_attendance_smoke.sql` covers `attendance_inactive`, the approved cohort and Client/Super Admin rejection | Published policy contains exactly Employee/Manager/CEO; Client and untracked staff denied |
| P2 | `attendance_policies.work_start/work_end/break_windows/weekends` (`20261209081223...:7-12`); break windows must sit inside the shift (`...:75-110`); RPCs use Asia/Ulaanbaatar explicitly | **Met (Batch 06)** | `phase4_attendance_smoke.sql` asserts 10:07 late against the approved 10:00 start; the E2E attendance fixture now publishes Mon–Fri 10:00–19:00 with a 13:00–14:00 break | Published policy is Mon–Fri 10:00–19:00, break 13:00–14:00; late/break math asserted at 10:00 and 13:00 Ulaanbaatar |
| P3 | `attendance_policies.holidays date[]` (`...:12`); `kpi_attendance_days` treats `holiday` as non-working (`20261210092000_phase4_kpi_overtime_team_history.sql:34-39`); Batch 06 adds `mongolian_public_holidays(year)` for the fixed statutory days and `workspace_is_holiday(org, day)` for policy holidays plus `public.holidays` (`20261211090000...:89-117`) | **Partial (Batch 06)** | `phase4_attendance_smoke.sql` covers statutory and company holidays across the formula; no lunar festival dates are seeded | Fixed major public holidays resolve per year without a data source; lunar holidays (Tsagaan Sar, etc.) still need an owner-supplied calendar |
| P4 | `attendance_events` action `overtime_start` is self-declared (`20261210142625...:54-59`, `:86`); KPI derives minutes from the first `overtime_start` (`20261210092000...`); Batch 06 adds the `overtime` request kind, Manager decision (`20261211090000...:277-363`) and gates KPI minutes on an approved covering request (`...:595-660`) | **Met (Batch 06)** | `phase4_attendance_smoke.sql` asserts approved overtime counts and the same shape without approval does not; self-approval is refused | Overtime requires a Manager approval record before it counts; unapproved declarations do not score |
| P5 | Geofence only for `clock_in`/`clock_out` (`20261210142625...:17,73-83`); haversine + `max_accuracy_m`; radius 10–5000 validation (`20261209081223...`); Ventura reference in `REQUIREMENTS_TRACEABILITY.md` Batch 3; Batch 06 keeps the same Ventura-compatible haversine and only requests location for office clock-in/out (`20261211090000...:138,198-219`) | **Met (Batch 06)** | Geofenced clock-in/out, outside-radius failure and non-geofenced break/WFH/trip actions in `phase4_attendance_smoke.sql` and the E2E attendance case | Published office geofence; break/WFH/trip actions never geofenced; Ventura parity re-checked |
| P6 | `attendance_locations` inserted only when `geofence` and `retention_days` are both set (`20261210142625...:87-90`); `purge_expired_attendance_locations()` + pg_cron (`20261209084136...`); Batch 06's clock RPC never writes `attendance_locations` and only stores `location_status`/`location_failure` (`20261211090000...:196-228`) | **Met (Batch 06)** | "no raw-coordinate row" assertion in `phase4_attendance_smoke.sql`; the E2E case verifies without ever persisting coordinates | Coordinates are never persisted after verification; if retention is configured, the purge job must be active (release gate G3) |
| P7 | Out-of-radius / missing accuracy raised `attendance_location_required` or `attendance_outside` and wrote nothing (`20261210142625...:73-83`); `attendance_events.location_verified` was a boolean only (`20261209081223...:28`); Batch 06 writes every event with `location_status`/`location_failure`/`review_status` and adds the CEO-only location queue (`20261211090000...:196-228,460-522`) | **Met (Batch 06)** | `phase4_attendance_smoke.sql` records accuracy, outside and unavailable failures, resolves them as CEO only and refuses CEO self-review; the E2E case clocks in/out with a denied permission and an out-of-radius fix | A location failure still records the attendance event with a review flag; a reviewer can resolve it; no silent acceptance |
| P8 | `rpc_attendance_correction_decide` required `attendance.review` + AAL2 and blocked self-decision (`20261210091000...:55,63`); the permission defaults `false` for every editable role (`20261210090000...:19-21`); Batch 06 binds the inbox and decision to the CEO role and keeps self-decision blocked (`20261211090000...:398-457`) | **Met (Batch 06)** | `phase4_attendance_smoke.sql` proves Manager `forbidden`, CEO succeeds and CEO self-decision is refused; the Manager E2E case asserts a 403 correction inbox | Only the CEO can decide corrections, regardless of other grants; Manager denied |
| P9 | `attendance_requests` had one decision stage: `pending/approved/rejected/cancelled`, `decided_by/decided_at/decision_note` (`20261210090000...:42-50`); `rpc_attendance_request_decide` (`...:220-245`) required `attendance.request.approve` + AAL2; Batch 06 adds `manager_approved`, `manager_decided_by/at/note` and role-bound stages (`20261211090000...:65-82,277-392`) | **Met (Batch 06)** | `phase4_attendance_smoke.sql` runs Manager review → CEO final, Manager rejection, CEO skip denial and self-review denial; the Manager E2E case gets the first-stage inbox | Manager review stage then CEO final approval, both recorded; either stage can reject; self-approval blocked |
| P10 | `ventura_task_kpi`, `ventura_attendance_kpi`, `kpi_attendance_days` (`20261209081223...`, `20261210092000...`) | Met | `batch3_workspace_smoke.sql` formula fixtures; Ventura logic audit | Re-run against the approved 10:00–19:00 policy after activation |
| P11 | `rpc_kpi_team` required AAL2 + `kpi.team.read` (`20261210092000...:175-177`); Super Admin is implicit; every other role defaults off; Batch 07 binds `rpc_kpi_team` and `rpc_kpi_workspace.can_read_team` to `current_role() in ('ceo','super_admin')` (`20261211110000...:428-489`) | **Met (Batch 07)** | `phase4_attendance_smoke.sql` proves a Manager granted `kpi.team.read` still gets `forbidden`; CEO reads team KPI; employees read only personal | Only CEO and Super Admin can read team KPI; a Manager granted another permission still cannot; employees read only personal |
| P12 | Closed months insert `on conflict do nothing` and store `day_detail` (`20261210141237...:95-131`); Batch 07 adds append-only `kpi_snapshot_corrections` and applies corrections in `rpc_kpi_history`/`rpc_kpi_workspace` without rewriting the snapshot (`20261211110000...:492-607`) | **Met (Batch 07)** | `batch7_business_policies_smoke.sql` corrects a frozen month as CEO, asserts the original snapshot row is unchanged, the correction records actor/reason/before/after, and a Manager correction is refused | A closed month stays frozen under later policy changes; any correction is an explicit, audited adjustment that records actor, reason and before/after |
| P13 | `rpc_submit_purchase` requires Employee; `can_forward` is Manager on `submitted`; `approve` requires CEO on `forwarded` (`20261209081225...:121-122,205-206`); status machine starts `submitted` (`...:17`); Batch 07 lets the CEO decide `submitted` directly and rejects forwarding (`20261211110000...:119-289`) | **Met (Batch 07)** | Business-ops E2E submits as Employee, sees no forward control as Manager, and approves as CEO; `cross_brand_isolation_smoke.sql` expects the Manager forward to raise `insufficient_privilege` | CEO approves a `submitted` request directly; no Manager forwarding state is required; existing forward/return paths are retired or explicitly rejected |
| P14 | `verify` requires `workspace_finance_scope` (Manager/CEO/SA + project + AAL2) with no self-verification block (`20261209081225...:231-236,76-82`) | Met (already allowed) | Record→verify→post browser/SQL flow | Manager can verify a receipt they uploaded; audit records the verifier |
| P15 | `workspace_purchasing_policy.allow_external_rentals` defaults `false` (`20261209081225...:4`); UI panel hidden unless enabled; Batch 07 makes `rpc_record_external_rental` always raise `external_rentals_disabled` and `rpc_configure_purchasing` rejects `p_external = true` (`20261211110000...:325-360`) | **Met (Batch 07)** | `batch7_business_policies_smoke.sql` refuses the rental RPC and the enabling configuration | Rental surfaces and the RPC are unavailable while disabled; no policy can accidentally enable them |
| P16 | `post` inserts `equipment_assets` when `durable` and always posts a ledger expense; `durable` comes from `classifications` (`20261209081225...:237-248`); Batch 07 adds a prospective duplicate guard for serial/registration and keeps consumables as expenses (`20261211110000...:362-400`) | Met (Batch 07) | Durable asset + ledger assertions; duplicate serial rejected | Approved classifications mark durable items into Equipment and consumables only as expenses; re-post stays idempotent |
| P17 | No expiry or cleanup for `awaiting_receipt`; Batch 07 sets `receipt_expires_at = now() + interval '7 days'` on recording, adds `receipt_expired_at`, and provides the audited idempotent `rpc_expire_abandoned_receipts` plus an hourly pg_cron schedule where the extension exists (`20261211110000...:100-322`) | **Met (Batch 07)** | `batch7_business_policies_smoke.sql` records a receipt, expires it, asserts the evidence is deleted, the request returns to `approved` and the audit row is written; a second run expires nothing | Unsubmitted/abandoned receipts and their evidence are removed after seven days by an audited, idempotent job |
| P18 | `ledger_entries` and `rpc_post_ledger` require a project (`20261210141237...:1-52`); `Finance.tsx` shows project balances and payment/expense forms only; Batch 07 allows a nullable `project_id` for org-wide expenses, adds `rpc_post_general_expense`/`rpc_general_expenses` and the Finance "Ерөнхий зардал" surface (`20261211110000...:1-98`) | **Met (Batch 07)** | `batch7_business_policies_smoke.sql` posts and lists a general expense with idempotent replay; the Finance E2E reloads the saved entry | General (non-project) expenses are created and listed inside Finance with the same authorization, audit and reversal rules |
| P19 | `finance-evidence` is private; `workspace_receipt_access` gates reads through `workspace_finance_scope`, so any Manager with project view + AAL2 can read (`20261209081225...:84-100`); write path is narrowed to the recording Manager while `awaiting_receipt`; Batch 07 narrows reads to CEO/Super Admin at AAL2 plus the recording Manager's own upload, and withholds receipt paths from others (`20261211110000...:119-200`) | **Met (Batch 07)** | `batch7_business_policies_smoke.sql` asserts a non-recording Manager cannot read or sign the receipt while the CEO can; the business-ops E2E shows the receipt only to the recording Manager | Archive is readable only by CEO/Super Admin; Managers can upload/verify only the receipt they are authorized for, with no general browse |
| P20 | Approve-first (`20261214090000_auth_approve_first_device_trust.sql`); `require_privileged_mfa()` = bound 7-day trust or aal2 with amr ≤7d; `require_fresh_mfa()` for recovery/MFA/privilege escalation; registration decide uses session assurance | Met | `auth_device_trust_smoke.sql`; registration-mfa E2E | Applicant MFA not required pre-approve; trust expiry/replay/revoke enforced server-side |
| P21 | Current SPA screens under `frontend/src/pages/` and `frontend/src/App.tsx` | Met (authoritative) | Five-role browser baseline | No redesign; visual signoff (D1) remains a separate release gate |

## 3. Exact conflicts requiring code changes (not this batch)

> **Status:** Batch 07 (`supabase/migrations/20261211110000_batch7_remaining_business_policies.sql`)
> closed conflicts 5–9 below (purchase forwarding, evidence reads, general expenses, receipt
> expiry, team KPI). The list is retained as the Batch 05 delta record.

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

These must be answered by the owner before the remaining conflicting policies are implemented.
Batch 06 resolved items 6, 7, 8 and 9 to the extent the approved policy allowed (see §7) and left
every unapproved choice untouched.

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

## 7. Batch 06 outcome (2026-12-11)

Batch 06 implemented the nine approved attendance policies additively in
`supabase/migrations/20261211090000_batch6_attendance_policy.sql`. Existing rows were preserved:
new columns are nullable or defaulted, historical events keep `review_status = 'none'`, and the
policy applies to events and requests created after it is published.

| Policy | Outcome |
| --- | --- |
| P1 Employee/Manager/CEO cohort | Met — publish validation rejects any other role; Client and untracked actors remain denied |
| P2 Mon–Fri 10:00–19:00, break 13:00–14:00, Asia/Ulaanbaatar | Met — published through the existing policy table; no schedule hard-coded |
| P3 Mongolian holidays + company holidays | Partial — fixed statutory dates derive from `mongolian_public_holidays(year)`; company holidays come from the policy array or `public.holidays`; lunar festival dates are not invented and stay owner-supplied |
| P4 Manager-approved overtime, no self-approval | Met — new `overtime` request kind with Manager decision; KPI counts overtime only inside an approved interval |
| P5 Ventura office geofence reused | Met — same haversine/accuracy logic; nothing about Ventura was modified |
| P6 Coordinates discarded after verification | Met — the clock RPC performs the check in memory and writes only `location_status`/`location_failure`; no `attendance_locations` row is created |
| P7 Failed/denied location still records and flags | Met — event is written with `review_status = 'pending'`, surfaced to the actor, and queued in the CEO-only location inbox |
| P8 CEO-only correction approval | Met — inbox and decision are CEO-bound; CEO self-decision remains refused |
| P9 Manager review then CEO final approval | Met — `manager_approved` stage; stage 1 is Manager-only, stage 2 CEO-only; CEO cannot skip stage 1 |

Escalation cases with no approved rule stay **pending and blocked**: a CEO's own leave/WFH/trip or
correction, a Manager's own request (no self-review), and any request whose stage has no eligible
role. They remain visible to the requester as pending, never appear in a reviewer queue they are
not entitled to, and cannot be force-transitioned by another role.

**Batch 07 update.** P11 team KPI role binding, P12 audited KPI corrections, P13 direct CEO
purchase approval, P15 disabled external rentals, P17 seven-day receipt expiry, P18 general
expenses and P19 finance-evidence privacy are implemented and tested locally (see the matrix
above). Still open for a later batch or owner decision: the purchase ceiling (item 4), lunar
holiday dates (P3) and visual signoff (D1).
