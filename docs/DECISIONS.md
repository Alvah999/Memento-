# MEMENTOS decision register

## Approved for Batch 1

- `Memento-` is canonical. `ventura-reference` is read-only. Build the local baseline on `integration/master-system` from verified `origin/main` at `680b412`.
- Batch 1 covers environment setup, synthetic verification and documentation. Existing security and owner gates apply to later batches and production actions.
- The new workspace excludes the Client portal and rejects Client workspace sign-in. Keep historical accounts, brand links, records and legacy backend access rules. This change is confined to the SPA.

## Approved for Batch 3

- Use verified Ventura attendance and KPI rules and fixtures. Operational dates use Asia/Ulaanbaatar and events use UTC instants. Approved shift hours, breaks and holidays are configured prospectively. Geolocation occurs only when the user explicitly clocks in or out under an active policy. Raw coordinates are discarded unless an explicit retention period is configured with an active expiry job.
- Employees submit purchase requests, Managers forward them, and CEOs approve or return them. Managers record actual purchases and upload receipts. Existing authorized finance roles must verify receipts before posting to the ledger. Use the existing protected-action MFA and project scope. Keep external rentals separate from internal reservations and private evidence separate from Materials.
- Native policy configuration is available through the AAL2 Super Admin RPCs `rpc_publish_attendance_policy` and `rpc_configure_purchasing`. No organization policy or monetary threshold was seeded. Synthetic values used in tests do not establish defaults.

## Open owner decisions

| Decision | Evidence and dependency |
| --- | --- |
| Effective MFA policy | Batch 2 authorizes verified TOTP during native signup, reuse of verified sessions, and retention of existing protected-action gates. The deployed policy and migration level still need release verification. |
| Attendance policy defaults | Specify the staff cohort, shift and break times, weekends and holiday calendar. Confirm geofence, accuracy, denied-location handling and raw-coordinate retention before policy activation. The tracked frontend header permits same-origin geolocation. An approved production policy is still required. |
| Attendance review and KPI scope | Confirm the MEMENTOS role mapping for correction review, overtime declarations, leave and remote-work inputs, team KPI access and historical snapshots. Personal scoring uses only currently supported event and report inputs. |
| Purchasing rules | Confirm the purchase ceiling and handling above it, rental eligibility and terms, durable or consumable classifications, and how long to retain abandoned staged receipts. Rentals and automated durable inventory classification depend on explicit policy. |
| Approved assets | The cited [Master UI file](https://www.figma.com/design/WbwkPrFZRqB6aSXv9hFPb3) was opened and rendered. It contains desktop Projects list and Kanban, Calendar and brand-switcher references with earlier Client navigation. Confirm final screen exports and original logo provenance before visual signoff. |
| Finance placement | Confirm where authorized users access non-project expenses and who can access private evidence. Preserve existing authorized access during the transition. |

The served frontend selects native Supabase in Singapore. Older Django-default examples and deployment notes describe another path. The active Django integration, live migration level and authenticated health still need verification before any production configuration proposal.
