# Singapore encrypted backup runbook

**Project:** `rtlmuclxvwdmoziwnzri`  
**When:** Before **any** production DDL/DML/ETL on Singapore.  
**Owner ACK required** before restore tests that write, and before Phase 1 migrations.

## 1. Dashboard snapshot (fast, official)

1. Supabase Dashboard → Project `memento-os` (Singapore) → **Database** → **Backups**.  
2. Confirm PITR / daily backup freshness (Free plan: daily backups per plan limits).  
3. Record timestamp (Asia/Ulaanbaatar) and operator name in the cutover checklist.

## 2. Logical dump (encrypted at rest)

Run from a trusted CI/operator machine (not the SPA; no laptop-only dependency for production — prefer GitHub Actions secret-backed job or Cloud Agent with allowlisted egress).

```bash
# Session pooler URI from Dashboard → Connect (role with read access).
# Never commit the URI or dump.

pg_dump "$SUPABASE_DB_URL_SESSION" \
  --format=custom \
  --no-owner \
  --no-acl \
  --exclude-schema=supabase_functions \
  -f "memento-sg-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Encrypt (age or GPG). Example with age:
age -r "$BACKUP_AGE_RECIPIENT" \
  -o "memento-sg-....dump.age" \
  "memento-sg-....dump"

shred -u "memento-sg-....dump"   # remove plaintext
```

Store the `.age` / `.gpg` artifact in a private bucket or encrypted vault. Record SHA-256 of the ciphertext.

## 3. Verify (read-only)

```bash
age -d -i "$BACKUP_AGE_IDENTITY" -o /tmp/verify.dump "memento-sg-....dump.age"
pg_restore -l /tmp/verify.dump | head
# Confirm accounts_user, domain_brand, domain_project appear in TOC
shred -u /tmp/verify.dump
```

## 4. Auth & Storage notes

- `pg_dump` covers Postgres (Django + any native tables).  
- `auth.users` is currently empty on Singapore — dump still captures auth schema.  
- Storage objects: currently **0**; if files are later uploaded, also snapshot Storage (Dashboard or `supabase storage` CLI) before ETL.

## 5. Gate

| Check | Done |
|-------|------|
| Dashboard backup timestamp noted | ☐ |
| Encrypted logical dump stored off-laptop | ☐ |
| Ciphertext checksum recorded | ☐ |
| TOC lists core Django tables | ☐ |
| Product owner approved Phase 1 DDL | ☐ |

**No migration apply until this table is complete.**
