# Pending Singapore migrations (NOT applied)

These notes are for the approved cutover. **Do not** `db push` or MCP `apply_migration` until:

1. [`docs/SINGAPORE_BACKUP_RUNBOOK.md`](../../docs/SINGAPORE_BACKUP_RUNBOOK.md) complete  
2. Product owner approval  

## Intended sequence

1. Apply additive files from `../migrations/20261125_01` … `20261126_19` against Singapore (creates native tables; leaves `domain_*` intact).  
2. Run ETL SQL (to be authored in a follow-up PR after schema dry-run on local Docker) copying UUID-preserving rows from `domain_*` → native tables.  
3. Auth Admin createUser with matching UUIDs + password strategy (reset / demo re-seed / Edge Argon2).  
4. Storage bucket upload for attachment files.  

Seoul project must not receive production writes for this track.
