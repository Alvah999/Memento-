# Progress Log

## 2026-11-25 (Asia/Ulaanbaatar)

### Done

- #11 / #12 merged: production nav track + Supabase Auth dual-run + PostgREST list adapters.
- **Module adapters (this branch):** Chats (list/messages/send/read + Realtime subscribe), CRM brands/directory, Finance ledger summary, Client Portal summary/feedback via `lib/supabase/modules.ts` + `lib/data.ts`.
- Default remains `VITE_DATA_BACKEND=django`. Finance mutations still Django until UI wires `rpc_post_ledger`.

### Next

1. Figma exports / MCP upgrade → Welcome / Auth / Projects Kanban+Gantt.
2. Wire finance payment/expense posts through `rpc_post_ledger`.
3. Reports Edge export + Notifications adapter.
4. Automated RLS pgTAP / Deno tests.
5. Staging Preview with Supabase flag — then request prod approval.

### Discrepancies filed

See `REQUIREMENTS_TRACEABILITY.md` (D1–D8).
