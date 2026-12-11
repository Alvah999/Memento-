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
- **MFA.** Mandatory enrollment at signup, reuse of verified sessions, and protected-action assurance are retained.
- **UI.** The current MEMENTOS design is authoritative.

No policy above was implemented in Batch 05; that batch is documentation-only. Where the current
code enforces a different rule, the conflict is listed in the reconciliation document and remains
open.

## Open owner decisions

| Decision | Evidence and dependency |
| --- | --- |
| Numeric geofence parameters | "Office" is approved, but latitude, longitude, radius and `max_accuracy_m` are not yet supplied. P5–P7 cannot be exercised or activated without them. |
| Self-approval and escalation | Who approves the CEO's own correction, leave/WFH/trip and purchase; how Manager self-review and Manager+CEO dual roles resolve; whether the CEO can override a Manager rejection. See reconciliation §6. |
| Holiday calendar source | The Mongolian public holiday list and company holiday owner/maintenance window are undefined. |
| Historical KPI correction authority | Who may correct a frozen month and whether a correction edits the snapshot or adds an audited adjustment. |
| Seven-day receipt cleanup start | Whether the seven days count from approval, recording or last activity, and whether the request outlives its evidence. |
| General expense scope | Whether general expenses are org-wide, brand-scoped or both, and which roles may create/read/reverse them inside Finance. |
| Approved assets | The cited [Master UI file](https://www.figma.com/design/WbwkPrFZRqB6aSXv9hFPb3) was opened and rendered. It contains desktop Projects list and Kanban, Calendar and brand-switcher references with earlier Client navigation. Confirm final screen exports and original logo provenance before visual signoff. |

The served frontend selects native Supabase in Singapore. Older Django-default examples and deployment notes describe another path. The active Django integration, live migration level and authenticated health still need verification before any production configuration proposal.
