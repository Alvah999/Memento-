# Production cutover — owner approval gate

**Tip branch:** `cursor/final-release-cc9a`  
**Official apps (permanent):**

1. https://mementos-app.vercel.app — Mementos  
2. https://mementosadmin.vercel.app — MementosAdmin  

Reply **`APPROVE CUTOVER`** only when you want tip production promotion executed.

## Pre-flight (already prepared)

- [x] Permanent official pair documented  
- [x] Tip CSRF/CORS allowlist = official pair; unowned `mementos.vercel.app` blocklisted  
- [x] SPA recovery uses origin `/login`; Edge `APP_URL` → mementosadmin  
- [x] Living Door + roles + MFA + product surfaces on tip  
- [ ] Tip commit CI + Security PASS (see PR #47 checks)  
- [ ] Supabase Dashboard Auth URLs scrubbed to official pair only  

## On `APPROVE CUTOVER` (agent executes)

1. Merge/promote tip so production SPA + API run tip CSRF blocklist (drops omega ACAO).  
2. Assign production aliases to tip-ready deployments for `mementos-app` + `mementosadmin` only.  
3. Re-verify login + password-recovery `redirect_to` on both official hosts.  
4. Retire redundant public aliases safely (`memento-os-omega`, `mementos-admin-app`): remove or protect; keep deployment rollback refs.  
5. Preserve repos, API project, Singapore DB/SoR, Edge functions.

## Explicitly not done until approval

- Tip → production promote  
- Alias deletion / preview lockdown  
- Any redesign or new features  
