# MEMENTOS OS — Final integration & production release readiness

**QA update:** 2026-12-06 14:15 Asia/Ulaanbaatar  
**Integrated commit:** `cursor/final-release-cc9a` tip (mig 66–74 + MFA + org-scoped notify + approved-domain CSRF)  
**Owner-approved production SPA hosts:** `mementosadmin.vercel.app` · `mementos-app.vercel.app`  
**Verdict:** **NO-GO for production promotion** — tip acceptance/CI/security clear; **explicit owner cutover** of tip → approved aliases still required. `mementos.vercel.app` is **out of scope** (not required).

Classification: `PASS` | `FAIL` | `BLOCKED` | `UNTESTED`

---

## Executive summary

Final release branch consolidates the approved stack, Super Admin MFA/multi-brand, and pilot UI. Singapore SoR healthy through mig **74**. TC-001/TC-002 **PASS**. Owner confirmed final domains are **`mementosadmin`** + **`mementos-app`** — domain-transfer of `mementos.vercel.app` is **obsolete** and removed from blockers.

Production SPA/API remain on `main` until explicit cutover. **No production tip promotion performed.**

---

## Target URLs (verified this pass)

| URL | HTTP | Maps to | Notes |
|-----|------|---------|-------|
| `https://mementosadmin.vercel.app` | **200** | `mementos-admin` | Owner-approved; title MEMENTO VIVERE; `/login` **200** |
| `https://mementos-app.vercel.app` | **200** | `mementos-admin` | Owner-approved; same deployment etag; `/login` **200** |
| `https://memento-os-api.vercel.app` | API | `memento-os-api` | Dual-run Django bridge; CSRF env aligned to approved SPA hosts |
| `https://memento-os-omega.vercel.app` | **403** | same SPA project | Intentional WAF deny (legacy) |
| `https://mementos-admin-app.vercel.app` | **403** | same SPA project | Intentional WAF deny (legacy) |
| `https://mementos.vercel.app` | **200** | **Other team** | Out of scope — not an owner-approved host |

---

## Domain / Auth / CORS verification

| Check | Result |
|-------|--------|
| Vercel domains on `mementos-admin` | `mementosadmin`, `mementos-app` **verified** (plus legacy omega/admin-app) |
| SPA prod env | `VITE_DATA_BACKEND=supabase`, Singapore URL |
| Password recovery SPA | `resetPasswordForEmail` → `{origin}/login`; `/login` **200** on both approved hosts |
| Admin recovery Edge | `admin-user-ops` `redirectTo` → `APP_URL/login` (default `mementosadmin`) |
| Auth recover API | HTTP **200** for both approved `redirect_to` values (Singapore) |
| Django CSRF defaults (tip) | Both approved hosts allowlisted; omega/admin-app/`mementos.vercel.app` blocklisted |
| Live API CSRF env | `DJANGO_CSRF_TRUSTED_ORIGINS` set to approved hosts only (redeploy for pickup) |
| CSRF cookie | `SameSite=None; Secure` with `DJANGO_CROSS_SITE_COOKIES=1` |

---

## Requirements / TC results

| ID | Result | Evidence |
|----|--------|----------|
| TC-001 Registration | **PASS (P)** | Brevo + pending re-verify |
| TC-002 Registration approval | **PASS (P)** | Owner AAL2 decide; qa01 → ceo |
| Separate app URLs | **PASS** | Owner-approved `mementosadmin` + `mementos-app` both live |
| Frontend build | **PASS** | tip |
| Django domain tests | **PASS** | 42 OK |
| Tip CI / Bugbot / Security | **PASS** | mig 74 notify org-scope included |

---

## Remaining blockers & owner actions

1. **Explicit cutover** of `cursor/final-release-cc9a` tip → `mementosadmin.vercel.app` + `mementos-app.vercel.app` (and API if desired).  
2. Optional: keep omega / `mementos-admin-app` WAF denies.  
3. Do **not** promote until owner signs cutover.

---

## Sign-off

| Role | Status |
|------|--------|
| QA / integration | **NO-GO for prod promote** — domain-transfer requirement removed; cutover approval remains |
| Owner production approval | **Required** (explicit tip → aliases) |
