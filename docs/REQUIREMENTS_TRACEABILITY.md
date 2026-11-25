# Requirements Traceability & Discrepancies

Authority: Final PRD v1.0, SRS, ERD, API spec, approved navigation (this brief), Figma Master UI.  
Workload v1.1 remains proposed until scope confirmation.

## Discrepancies (need clarification / assets)

| ID | Topic | Current repo | New mandate | Decision |
|----|--------|--------------|-------------|----------|
| D1 | Figma access | Prior Calendar frames available; Master MCP rate-limited (Starter) | Pixel-accurate Welcome/Auth/Kanban/Gantt | **Blocked** — need exports or MCP upgrade; not inventing UI |
| D2 | Primary nav | Tasks + Calendar in WORKSPACE; People under Management | No Tasks/Calendar/People/Brands/Approvals/Workload/Notifications as primary items | **Implementing** sidebar per mandate; routes retained |
| D3 | Auth marketing copy | Login hero has slogans + demo grid | Welcome: logo + artwork + Enter only; no slogans | Deferred until Figma assets |
| D4 | Tailwind | Custom `styles.css` only | Tailwind required in stack | Add Tailwind incrementally; do not rebuild working screens blindly |
| D5 | TanStack Query | Not installed | Allowed where appropriate | Add when cutting modules to Supabase fetches |
| D6 | Projects views | List/detail only | Table + Kanban + Gantt inside Projects | Pending Figma + implementation |
| D7 | CRM scope | Existing CRM pages | Preserve until docs clarified | No expansion |
| D8 | Django API | Live on Vercel | Prefer Supabase-only unless documented need | Keep as dual-run until parity verified |

## Contextual access (proposed for removed sidebar items)

| Feature | Proposed access | Status |
|---------|-----------------|--------|
| Tasks | Project detail; Dashboard “Open tasks”; global search; `/tasks` deep link | Routes kept |
| Calendar / Workload | Dashboard deadlines; Reports; `/calendar` deep link; Project Gantt later | Needs confirmation |
| Approvals | Dashboard “Pending approvals”; topbar badge → `/approvals` | Topbar link added |
| People | Settings → Users; `/people` deep link | Needs confirmation |
| Brands | Global brand switcher; Settings brand admin; `/brands/:id` | Switcher remains |
| Notifications | Topbar bell → `/notifications` | Topbar link added |
| Workload matrix | Calendar Workload tab; People; Reports export (v1.1) | Keep until nav confirmed |

## Module → implementation map

| Module | Django | Seoul SQL | Frontend | RLS |
|--------|--------|-----------|----------|-----|
| Auth | Session+CSRF | Auth + memberships | Dual-run | Helpers + MFA gate |
| Brands | REST | `brands` + RPC contacts | UUID switcher | `can_manage_brand` |
| Projects/Tasks | REST | Tables + patch triggers | Pages | `can_view_project` |
| Finance | REST | `rpc_post_ledger` | Page | Manager + overpay |
| Chats | REST | `messages` Realtime-ready | Page | Project-scoped |
| Materials | REST+files | Storage ACL | Page | `can_read/write_attachment` |
| Portal | REST | Shares + feedback | Portal shell | Client isolation |
