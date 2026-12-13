# Batch 06.7 plan — Projects, Tasks, Dashboard only

Status: **local final implementation complete — owner UI verification.** No production, Singapore, `main` merge, deploy or domain changes. See `docs/BATCH_06_7_ACCEPTANCE.md`.

## Scope (narrowed)

In scope: **Projects, Tasks, Dashboard** only.

1. Complete Project and Task workflows first.
2. Instant drag-and-drop, persistent ordering, date adjustments, status synchronization.
3. Approved status colors across these sections.
4. Approved Dashboard UI/UX improvements.
5. Fix attendance RPC **only if** it breaks Dashboard.
6. Verify Manager → CEO → Employee → Manager on **real local** DB records.
7. Add Task: create/assign overlay, shared assignees, deadline proposals, recurrence, overdue daily notify.

**Deferred:** unrelated Attendance, Finance, KPI, Equipment, Settings work.

**Super Admin full access:** inherits CEO + Manager + Employee across FE controls, routes, RPCs and RLS via `is_ceo_equivalent` / `is_manager_equivalent` + `has_permission` short-circuit — not frontend-only overrides. MFA, audit, approval stages and no-self-approval preserved (`20261213160000_batch67_super_admin_inheritance.sql`).

Preserve existing MEMENTOS design, infrastructure, RBAC, RLS, MFA. Prefer focused patches; no full-repo rescans or unnecessary rewrites. Targeted acceptance tests, then regression.

## Baseline

- Branch: `integration/master-system` (continue from actual HEAD).
- Local isolated Supabase + synthetic users only.

## Non-negotiable gates

- CEO approval, RBAC, MFA, RLS unchanged and not bypassed.
- No page refresh / remount / flicker / layout reset on Kanban moves.
- Optimistic Kanban visual response within **100ms**; persist status + order safely; handle rapid moves, concurrency, failed-save rollback.
- YY.MM.DD + Asia/Ulaanbaatar date semantics preserved.

## Approved status palette (Projects / Tasks / Dashboard)

| Semantic | Hex | Project | Task |
|---|---|---|---|
| Pending | `#64748B` | `planned` | `todo` |
| Active | `#2563EB` | `in_progress` | `in_progress` |
| Reviewing | `#D97706` | `review` | `in_review` |
| Upgrading | `#9333EA` | `revision` | `revision` |
| Finished | `#16A34A` | `done` | `done` |

Apply on List, Kanban, Gantt, Calendar (within Projects/Tasks), overlays and Dashboard surfaces touched by this batch.

## Execution order

1. Shared status color tokens + wire Projects/Tasks/Dashboard.
2. Additive `board_order` (or equivalent) + Kanban instant DnD / status sync.
3. Date adjustment persistence + cross-view sync (no remount).
4. Dashboard approved UI/UX (stats, progress bars, deadlines, avatars, role quick actions, greeting/schedule, approval inbox, attendance summary if RPC healthy).
5. Attendance RPC fix only if Dashboard load fails.
6. Targeted tests → full local regression; record SHA and GO/NO-GO (local only).

## Conflict

Batch 06.6 overlay-only project Kanban is superseded: instant legal DnD; overlay only when CEO approve / review / deliverables need UI.
