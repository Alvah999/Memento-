# MEMENTOS OS — Final consolidation readiness

**QA update:** 2026-12-06 15:25 Asia/Ulaanbaatar  
**Tip:** `cursor/final-release-cc9a`  
**SoR:** Singapore `rtlmuclxvwdmoziwnzri`

## Permanent official user-facing websites

| Application | Official URL |
|-------------|--------------|
| **Mementos** | https://mementos-app.vercel.app |
| **MementosAdmin** | https://mementosadmin.vercel.app |

Owner permanently approved this pair on 2026-12-06.  
`mementos.vercel.app` is **out of scope** (other Vercel team / empty CRA) and must not appear in any active auth redirect, CSRF allowlist, CORS allowlist, or password-recovery template.

---

## Auth / CORS / recovery (tip)

| Surface | Status |
|---------|--------|
| SPA `resetPasswordForEmail` | `{window.location.origin}/login` on official hosts |
| Edge `APP_URL` | `https://mementosadmin.vercel.app` |
| API `DJANGO_CSRF_TRUSTED_ORIGINS` env | `mementosadmin` + `mementos-app` only |
| Tip CSRF defaults + blocklist | official pair allowed; `mementos.vercel.app` / omega / admin-app denied |
| Live production API (main) | still has omega in **code** defaults until tip cutover |
| GoTrue recover | HTTP 200 for official `redirect_to` values |

**Dashboard action before/at cutover:** Supabase Auth → URL Configuration must list **only** the two official hosts (Site URL + Redirect URLs). Remove any `mementos.vercel.app` / omega / admin-app entries.

---

## Tip inventory preserved

Living Door login · five roles · MFA/AAL2 · RBAC · projects · tasks · reports · files · calendar  
Single SPA project `mementos-admin` · API `memento-os-api` · DB/SoR preserved

### Reports privacy (employee account directory)

| Role | `reports/employees` (account directory) |
|------|------------------------------------------|
| Super Admin | Full access (SPA + Django + `rpc_report_employees_directory` + AAL2) |
| CEO / Manager / Employee / Client | Denied (UI hidden; API 403; RPC forbidden; export blocked) |

Workload (`kind=workload` / `rpc_workload`), project/task/finance/personal analytics, and written reports are unchanged. Migration `75` applied on Singapore SoR.

### Project create / CEO approval chain

| Role | Create project | Approve planned project |
|------|----------------|-------------------------|
| Manager (assigned brands) | Yes via `rpc_create_project` | No |
| CEO | No | Yes (AAL2) |
| Employee / Client | No | No |

Manager create notifies CEO/SA (`project.pending`). Migration `76` applied on Singapore SoR. Brands create remains SA/CEO (`rpc_create_brand`).

---

## Production cutover — awaiting owner `APPROVE CUTOVER`

See `docs/PRODUCTION_CUTOVER.md`. Do **not** promote tip aliases or delete redundant domains until that explicit approval.

**Current gate:** tip CI + Security on tip SHA; then owner cutover approval.
