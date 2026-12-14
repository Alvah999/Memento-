# MEMENTOS — final workspace polish
A frontend-only integration kit, not an application replacement. Prepared against source files returned for Alvah999/Memento- integration/master-system on 2026-12-13. The user's local HEAD may be newer; review the actual current implementation before applying.

## Apply in the existing repo
1. Keep current branch and worktree. Read CURSOR.md. Do not reset, copy entire folders wholesale, or overwrite other work.
2. Copy the two NEW component files from this kit's frontend/src/components into the same repo-relative paths (merge if already present).
3. From repository root run `git apply --check docs/MEMENTOS_Final_Workspace_Polish/workspace-ui.patch`. If clean, `git apply docs/MEMENTOS_Final_Workspace_Polish/workspace-ui.patch`. If context differs, merge the small hunks semantically; do not force. Patch affects presentation and navigation only. It removes standalone Calendar from desktop sidebar and mobile bottom navigation but keeps its existing route and embedded Projects Calendar. Dashboard remains a separate route.
4. The existing code already has many workspace requirements. Compare against CURSOR.md. The reference/theme-tokens directory contains tested theme source and generator from the previous approved kit; merge only missing token fixes. The reference/workspace directory is the previous reference for existing list/Gantt/filters/overlays; do not replace current components or mutate business logic. Import any merged theme CSS BEFORE final-workspace-polish.css. Remove stale duplicate color rules where necessary.
5. Audit any remaining project/task title renderers, creation forms, search and notifications. Use WorkTypeIcon only where the item type is known. Keep unknown notification types unchanged. Colored Calendar chips may use the same icon in current text color for contrast; no icon alone indicates approval/completion. Preserve actual user data.
6. Verify existing functionality. One source concern: Projects WorkspaceGantt onSave currently checks row.kind !== "project" and returns; if task date changes are supposed to persist, verify current HEAD and report the gap. Reuse existing authorized frontend schedule action if already supported; do not expand permissions or alter backend. Apply remaining approved visual fixes with minimal diffs.
7. Retain existing API calls, drag/drop and optimistic rollback, overlay click handlers, role checks, route links, date and approval semantics. Existing data or live credentials must not be copied into test fixtures.

## Acceptance
- All six themes plus stored accents: readable titles, muted text, focused controls, buttons, borders, logo, cards, Calendar Month/Week/Day/Workload. 4.5:1 normal-text contrast; 3:1 meaningful large text/control boundaries. No low-opacity readable text.
- Folder + CircleCheck consistent across Dashboard, List, Kanban, Gantt, Calendar, project/task detail overlays, search, typed notifications. Existing lifecycle status dots, progress and overdue indicators stay distinct.
- Neutral columns; five equal columns minimum 240px, smooth horizontal scroll on smaller screens; two-line card title, full tooltip, compact context/count, avatars and deadline; no duplicate old symbols.
- List/Gantt/Calendar filters, visible date formats, authorized drag/resize and instant persistence. Dashboard remains separate; no Calendar nav shortcut on desktop/mobile, existing /calendar still works.
- Build, typecheck, full existing Playwright and required CI are mandatory. Do not skip/remove tests or claim release ready from token tests alone.
- Deploy only if every gate passes for the exact release SHA. Existing domains and database untouched; verify production using read-only workflows and roll back frontend if necessary.

## Verified here
Patch applied in a scratch copy of fetched source files (12 files). Theme reference tests: 6/6 passing including 36 accent combinations. No app checkout, full app build, browser E2E or deployment performed here. This kit requires Cursor to integrate and validate current HEAD.
