# MEMENTO OS — Workload & Overlap Extension (Proposed v1.1)

Source: uploaded PRD / SRS / UI handoff v1.1 addenda (2026-11-23). Does not alter approved v1.0 business workflow, roles, statuses, or the 15-module baseline.

## Product

Managers can see how many **unique** projects and tasks each person handles per Day / Week / Month / Year, which assignments overlap, and where capacity is unknown or overloaded.

## Implementation

| Area | Location |
|------|----------|
| Aggregation service | `backend/apps/domain/workload.py` |
| API | `GET /api/v1/workload/`, `GET /api/v1/workload/detail/` |
| Matrix UI | `frontend/src/components/WorkloadMatrix.tsx` |
| Surfaces | Calendar (Workload tab), People summary, Dashboard conflict KPI, Reports Workload export, Projects/Tasks conflict banners |

## Rules

- Count **distinct** project IDs and task IDs intersecting the period (a project with 10 tasks counts as 1 project).
- Overlaps: project concurrency, task concurrency, deadline coincidence (date-only), capacity overload (>100%).
- Missing effort/capacity → **Unknown**, never `0%`.
- Purple/white density heatmap; **pink only** for conflict risk.
- RBAC + brand scope reused from existing project/task access; Asia/Ulaanbaatar boundaries.

## Figma

Design file (created for v1.1 screens): https://www.figma.com/design/FgMReZOpETlmeyQ8m3RTPH  
Further frame population may require a Figma plan above Starter MCP rate limits.
