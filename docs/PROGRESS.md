# Progress Log

## 2026-11-25 (Asia/Ulaanbaatar) — mutations / authz pass

### Verified environment

| Surface | Result |
|---------|--------|
| Supabase `njblvebphfsahfhsupfo` (`memento-os-seoul`, `ap-northeast-2`) | `ACTIVE_HEALTHY` |
| Migrations through `20261125_17_revoke_anon_rpc` | Applied on Seoul |
| Vercel `memento-os` Preview | Django bridge default (`VITE_API_BASE` set; **no** `VITE_DATA_BACKEND` / `VITE_SUPABASE_*`) |
| Vercel production env | Supabase integration secrets present (`SUPABASE_*`, `POSTGRES_*`) — **not** wired as `VITE_*`; SPA still Django-first |
| Preview smoke | HTTP 200 + SPA shell + security headers (`X-Frame-Options=DENY`, nosniff) |

**Verified Preview URL (bugfix head, Django default):**  
https://memento-9spw4mfjd-aaminkhuslen-gmailcoms-projects.vercel.app  
Share (expires ~2026-11-26 13:16 Asia/Ulaanbaatar):  
https://memento-9spw4mfjd-aaminkhuslen-gmailcoms-projects.vercel.app/?_vercel_share=0K5oD7n3r3vuQ6OA5BE5WY51c5uH4gqe  

Stable branch alias (may lag until new deploy):  
https://memento-os-git-cursor-me-898951-aaminkhuslen-gmailcoms-projects.vercel.app

### Done this pass

- Finance payment/expense posts dual-run via `rpc_post_ledger` (`postLedgerEntry`).
- Notifications list + mark-read dual-run adapters.
- Settings TOTP MFA enroll/verify UI (Supabase mode, Super Admin / CEO).
- Migration 17: revoke `anon` EXECUTE on SECURITY DEFINER RPCs/helpers; lock trigger-only fns; fix `set_updated_at` search_path.
- Authz smoke SQL expanded (`supabase/tests/rls_smoke.sql`) — privilege checks pass on Seoul.
- Frontend production build: `tsc --noEmit && vite build` OK.

### AuthZ smoke (Seoul)

| Check | Expected | Observed |
|-------|----------|----------|
| `project_receivable` anon/auth EXECUTE | false | false / false |
| `rpc_me` / `rpc_post_ledger` anon EXECUTE | false | false |
| same RPCs authenticated EXECUTE | true | true |
| `handle_new_user` anon/auth EXECUTE | false | false |
| RLS on messages/ledger/notifications/projects/… | on | on |

### Still deferred / blockers

1. **Preview Supabase dual-run:** Preview lacks `VITE_SUPABASE_URL` + publishable key + optional `VITE_DATA_BACKEND=supabase`. Do **not** point Preview at Seoul production data without a staging branch / explicit approval.
2. **Figma Master UI:** MCP Starter rate-limited / frames not accessible → Welcome / Auth / Kanban+Gantt visual handoff blocked (D1).
3. **Reports Edge export** (xlsx/pdf) not started.
4. **Approvals / Settings / Calendar / Workload** mutations still Django in dual-run.
5. **MIME/size validation** for Storage uploads.
6. **Suspended membership** blanket on every policy — partially covered; full matrix audit remaining.
7. **Production release** — not requested; Django bridge preserved (`VITE_DATA_BACKEND` defaults django).

### Next

1. Human: create Supabase **staging** branch or Preview-only project; set Preview `VITE_*` without production data.
2. Approvals RPCs + topbar unread badge live subscribe.
3. Reports Edge Function scaffold.
4. Figma when assets available.
5. Request prod approval only after Preview supabase parity smoke.

---

## Earlier (same day)

- #11 / #12 merged; #13/#14 module adapters + closed-chat RLS write-lock.
- Default remains `VITE_DATA_BACKEND=django`.
