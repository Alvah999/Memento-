# Progress Log

## 2026-12-03 (UTC) — Pilot readiness QA (NO-GO)

- Maintained `docs/PILOT_READINESS.md` for Dec 3 18:00 deadline.
- Local Django suite + TC-001…011 harness: PASS on SQLite; production API login FAIL (SQLite on Vercel); omega SPA WAF 403; Singapore business rows empty after wipe.
- Agent stack #28–#40 held (no merge/deploy). Candidate SPA: `https://memento.aaminkhuslen.workers.dev` (auth E2E UNTESTED).

## 2026-11-27 (Asia/Ulaanbaatar) — Singapore permanent production SoR

### Decision
Product owner: Singapore `rtlmuclxvwdmoziwnzri` is the **permanent primary production backend**. Cancel Singapore→Seoul migration. Leave Seoul untouched.

### Read-only audit
- Singapore = Django ORM schema (`domain_*`, `accounts_user`) with live rows (6 users Argon2, 5 brands, 3 projects, …).
- `auth.users` = 0; no `rpc_*`; no Storage buckets; RLS on with **no** policies (Django lock-down).
- Native frontend (`VITE_DATA_BACKEND=supabase`) **cannot** cut over yet — genuine blockers documented in `docs/SINGAPORE_PRODUCTION_AUDIT.md`.
- Brand UUIDs match Seoul native copy (reference only).

### Safe work landed (no live DDL)
- Audit + compatibility plan + encrypted backup runbook + Cloudflare Pages guide.
- Retarget `.env.example`, `frontend/.env.example`, `supabase/config.toml`, `.cursor/mcp.json` to Singapore.
- SPA `_redirects` for Pages; deployment docs updated; Seoul removed from active deploy targets.

### Blocked on Amka approval
1. Encrypted Singapore backup verification.  
2. Additive native schema apply + ETL + Auth user creation on Singapore.  
3. Then `VITE_DATA_BACKEND=supabase` + Cloudflare Pages production deploy.

---

## 2026-11-25 (Asia/Ulaanbaatar) — Preview CORS / same-origin API

### Issue
Vercel Preview (`memento-9spw4mfjd-…`) → `memento-os-api` lacked `Access-Control-Allow-Origin` because only exact CSRF defaults were allowed, and `VITE_API_BASE` bypassed the SPA `/api` rewrite.

### Fix
- Allowlist MEMENTO preview hosts in `config/origins.py` (block `memento-os.vercel.app`)
- CORS middleware before CommonMiddleware; credentialed ACAO for allowlisted origins
- Frontend prefers same-origin `/api` on MEMENTO `*.vercel.app`
- Preview env: production keeps absolute `VITE_API_BASE`; this PR Preview forces Preview API until prod API ships allowlist

### Browser verification (2026-11-25 ~14:54 Asia/Ulaanbaatar)
- SPA Preview: `https://memento-9k50x5bl5-aaminkhuslen-gmailcoms-projects.vercel.app`
- API Preview: `https://memento-os-b8kw1ejfy-aaminkhuslen-gmailcoms-projects.vercel.app`
- Real-browser: invalid login 401, valid login 200 → dashboard, session survives reload, logout 200 → login. **No CORS errors.**
- Mode: cross-origin credentialed (VITE_FORCE_API_BASE=1 → Preview API) until production API allowlist is approved.
- Remaining: SPA `/api` rewrite to `memento-os-api.vercel.app` still returns Vercel `NOT_FOUND` (same-origin path blocked until rewrite + prod allowlist).

### Security harden (same day, Bugbot / Security Agent)
- Drop claimable `memento-os-*.vercel.app` CORS match.
- Replace per-request `CSRF_TRUSTED_ORIGINS` mutation with `SpaCsrfViewMiddleware`.
- `SpaSessionAuthentication` so DRF authenticated POSTs (logout) use the same allowlist.
- **Exact-origin only:** removed team-suffix hostname patterns (hyphen-concat spoof). Preview SPA Origins must be listed in `DJANGO_CSRF_TRUSTED_ORIGINS`.
- Prefer stable SPA git alias for Preview testing.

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
