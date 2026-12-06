# MEMENTOS OS — Final consolidation readiness

**QA update:** 2026-12-06 14:30 Asia/Ulaanbaatar  
**Tip:** `cursor/final-release-cc9a`  
**SoR:** Singapore `rtlmuclxvwdmoziwnzri`

## Verdict: **NO-GO for production tip cutover**

Blocker: intended app domain `mementos.vercel.app` is **owned by another Vercel team** (`409 owned-on-other-team` / `403 forbidden`). Auth must **not** redirect to that unowned host.

### Official user-facing links (owned & verified)

| Application | Official URL |
|-------------|--------------|
| **Mementos** | https://mementos-app.vercel.app |
| **MementosAdmin** | https://mementosadmin.vercel.app |

Intended but **unowned**: `https://mementos.vercel.app` (empty CRA on other team). Recover ownership before renaming official Mementos URL.

---

## Consolidation audit (PR #47)

| Surface | In tip? |
|---------|---------|
| Living Door login (approved) | **YES** — Gatekeeper alt branches not merged (would replace door) |
| Themes / pilot UI | **YES** (`851cee1`) |
| Five roles | **YES** — `super_admin,ceo,manager,employee,client` |
| MFA / AAL2 | **YES** |
| RBAC / projects / tasks / reports / files / calendar | **YES** |
| Feature branch SHAs “ahead” | Cherry-pick lineage; tip contains surfaces |
| Single SPA project | `mementos-admin` serves both official aliases (no duplicate apps) |
| Backend API | `memento-os-api` preserved |
| Redundant aliases | omega / admin-app **kept** (no premature delete) |

---

## Domain / auth / CORS

| Check | Result |
|-------|--------|
| Claim `mementos.vercel.app` | **FAIL** — other team |
| `mementosadmin` + `mementos-app` | **PASS** verified on `mementos-admin` |
| Auth redirects | origin-relative `/login`; Edge `APP_URL` → mementosadmin — **never** unowned host |
| CSRF/CORS tip + live API env | approved owned hosts only; unowned blocklisted |
| Password recovery | SPA + Edge paths verified earlier |

---

## Remaining for GO

1. Owner recovers `mementos.vercel.app` onto `mementos-admin` **or** formally accepts `mementos-app` as permanent Mementos URL.  
2. Explicit authorize tip cutover → two official aliases.  
3. After cutover: remove redundant aliases; protect obsolete previews (not before).

**No tip production promote. No premature alias deletion.**
