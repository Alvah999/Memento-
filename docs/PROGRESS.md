# Progress Log

## 2026-11-25 (Asia/Ulaanbaatar) — Preview CORS / same-origin API

### Issue
Vercel Preview (`memento-9spw4mfjd-…`) → `memento-os-api` lacked `Access-Control-Allow-Origin` because only exact CSRF defaults were allowed, and `VITE_API_BASE` bypassed the SPA `/api` rewrite.

### Fix
- Allowlist MEMENTO preview hosts in `config/origins.py` (block `memento-os.vercel.app`)
- CORS middleware before CommonMiddleware; credentialed ACAO for allowlisted origins
- Frontend prefers same-origin `/api` on MEMENTO `*.vercel.app`
- Preview env: production keeps absolute `VITE_API_BASE`; this PR Preview forces Preview API until prod API ships allowlist

---

## 2026-11-25 (Asia/Ulaanbaatar) — staging adapters + release readiness

### Security / stack

- #15 security re-review: **clear** (CI SUCCESS). Bugbot MFA issues resolved.
- Merge order: **#14 → #15 → #17 → #18**. Both #14 and #15 APPROVED + MERGEABLE.
- Did **not** merge or touch production.

### Adapters added (this branch)

- Approvals decide via `rpc_decide_approval` (migration 18 in repo; **not** applied to Seoul prod).
- Calendar feed + create via PostgREST/RPC.
- Reports table aggregations (workload still Django).
- Settings organization update dual-run.

### Staging environment

- **Blocked on billing approval:** Seoul `staging` branch ~$0.01344/hour.
- Preview remains Django-only; **no** Preview → Seoul prod wiring.

### Figma

- Session opened for Master file; MCP Starter **rate-limited** again (D1 remains).

### Docs

- `docs/RELEASE_READINESS.md` — tests, blockers, deploy steps.

### Next (needs Amka)

1. Approve staging branch cost (or provide staging project).  
2. Approve merge of #14 then #15 when ready.  
3. Figma upgrade/exports for UI audit.
4. Approve production API deploy of CORS allowlist so all Previews can use same-origin `/api` rewrite.

---

## Earlier same day

- #14 closed-chat RLS; #15 finance/notifications/MFA + anon RPC revoke on Seoul (through migration 17).
