# MEMENTOS decision register

## Approved for Batch 1

- `Memento-` is canonical. `ventura-reference` is read-only. Build the local baseline on `integration/master-system` from verified `origin/main` at `680b412`.
- Batch 1 covers environment setup, synthetic verification and documentation. Existing security and owner gates apply to later batches and production actions.
- The new workspace excludes the Client portal and rejects Client workspace sign-in. Keep historical accounts, brand links, records and legacy backend access rules. This change is confined to the SPA.

## Approved for Batch 3 (historical)

- Use verified Ventura attendance and KPI rules and fixtures. Operational dates use Asia/Ulaanbaatar and events use UTC instants. Approved shift hours, breaks and holidays are configured prospectively. Geolocation occurs only when the user explicitly clocks in or out under an active policy. Raw coordinates are discarded unless an explicit retention period is configured with an active expiry job.
- ~~Employees submit purchase requests, Managers forward them, and CEOs approve or return them.~~ **Superseded by Batch 05:** the CEO approves every purchase request directly; Manager forwarding is not required. Managers still record actual purchases and upload receipts. Receipt verification is by the authorized finance role; managers may verify their own uploads as approved in Batch 05. Protected-action MFA and project scope still apply. External rentals remain separate from internal reservations and private evidence remains separate from Materials.
- Native policy configuration is available through the AAL2 Super Admin RPCs `rpc_publish_attendance_policy` and `rpc_configure_purchasing`. No organization policy or monetary threshold was seeded. Synthetic values used in tests do not establish defaults.

## Approved for Batch 05 — owner policy reconciliation (2026-12-11)

Full policy-to-implementation matrix, conflicts and open edge cases:
[BATCH05_POLICY_RECONCILIATION.md](BATCH05_POLICY_RECONCILIATION.md).

- **Attendance.** Employee, Manager and CEO are tracked. Monday–Friday 10:00–19:00 with a 13:00–14:00 break, Asia/Ulaanbaatar. Holidays are Mongolian public holidays plus custom company holidays.
- **Overtime.** Manager-approved. (Current implementation self-declares `overtime_start`; conflict recorded for Batch 06.)
- **Geolocation.** Office check-in/out only, using Ventura's verified geofence functionality. Raw coordinates are discarded after verification. A location failure allows attendance and flags the event for review.
- **Attendance review.** Correction approval is CEO only. Leave, WFH and business trips get Manager review and CEO final approval.
- **KPI.** Verified Ventura formulas. Team visibility is CEO and Super Admin only; employees see personal results. Historical months are frozen, with audited corrections.
- **Purchasing.** The CEO directly approves every request; no Manager forwarding. Managers may verify their own uploads. External equipment rentals are disabled. Durable purchases enter Equipment; consumables remain expenses. Abandoned unsubmitted receipts are retained for seven days.
- **Finance.** General expenses live inside Finance. The financial evidence archive is readable by CEO and Super Admin only, with narrowly scoped Manager access for authorized upload and verification.
- **MFA.** Approve-first registration (applicant MFA after Super Admin approval). 7-day HttpOnly device trust with absolute `expires_at` (never extended by token refresh). Session assurance covers routine ops including registration decide; fresh MFA is required for password recovery, MFA changes, and privilege escalation.
- **UI.** The current MEMENTOS design is authoritative.

No policy above was implemented in Batch 05; that batch is documentation-only. Where the current
code enforces a different rule, the conflict is listed in the reconciliation document and remains
open.

## Implemented in Batch 07 — remaining business policies (2026-12-11)

Additive migration `supabase/migrations/20261211110000_batch7_remaining_business_policies.sql`.

- **Finance.** General expenses are organization-wide (no project) and tied to Finance; Managers,
  CEOs and Super Admins may create and list them, with AAL2, idempotency and audit. The financial
  evidence archive is readable by CEO/Super Admin at AAL2 and by the Manager who recorded the
  upload; receipt paths are withheld from everyone else.
- **Purchasing.** The CEO decides a `submitted` request directly; forwarding is retired and
  refused. Recording starts a seven-day `receipt_expires_at`; the audited
  `rpc_expire_abandoned_receipts` job deletes the unsubmitted evidence and returns the request to
  `approved` while keeping the request and its history. External rentals are disabled and cannot be
  re-enabled through `rpc_configure_purchasing`.
- **Equipment.** Durable classifications still enter Equipment; consumables remain expenses.
  Prospective duplicates by serial or registration number are rejected.
- **KPI.** Verified Ventura formulas are unchanged. Team reads are CEO/Super Admin only. Frozen
  months are never rewritten; corrections are append-only rows in `kpi_snapshot_corrections` with
  actor, reason and before/after values, applied when the month is read.
- **Scope note.** The owner instruction did not name the general-expense organization scope or the
  expiry clock start. This batch records the choices above (org-wide, Manager+; seven days from
  recording) as the implemented interpretation. If the owner requires a different scope or clock
  start, it is a new prospective migration.

## Open owner decisions

| Decision | Evidence and dependency |
| --- | --- |
| Numeric geofence parameters | "Office" is approved, but latitude, longitude, radius and `max_accuracy_m` are not yet supplied. P5–P7 cannot be exercised or activated without them. |
| Self-approval and escalation | Who approves the CEO's own correction, leave/WFH/trip and purchase; how Manager self-review and Manager+CEO dual roles resolve; whether the CEO can override a Manager rejection. See reconciliation §6. |
| Holiday calendar source | The Mongolian public holiday list and company holiday owner/maintenance window are undefined. |
| General expense owner confirmation | Batch 07 implements org-wide general expenses readable/writable by Manager, CEO and Super Admin; confirm or replace the scope and roles. |
| Approved assets | The cited [Master UI file](https://www.figma.com/design/WbwkPrFZRqB6aSXv9hFPb3) was opened and rendered. It contains desktop Projects list and Kanban, Calendar and brand-switcher references with earlier Client navigation. Confirm final screen exports and original logo provenance before visual signoff. |

The served frontend selects native Supabase in Singapore. Older Django-default examples and deployment notes describe another path. The active Django integration, live migration level and authenticated health still need verification before any production configuration proposal.
