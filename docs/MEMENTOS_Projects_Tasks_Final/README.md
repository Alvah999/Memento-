# MEMENTOS Projects & Tasks — FINAL UI/UX reference

This supersedes the older Projects/Tasks styling ZIPs, not the existing integrated Project Creation UI or Dashboard Final. Preserve the shell, typography (Nunito as approved), sidebar, themes, all existing functionality and approved business policies. Use the following files selectively; no dependency, schema, deployment or business-logic rewrite.

## Integrate on the actual current branch
1. Read local AGENTS/rules and existing Projects.tsx, Tasks.tsx, Calendar.tsx, TimelineRangeBar, ResourceScheduleBoard, ProjectComposerView/ProjectIntakeForm, WorkspaceOverlay, task drawer, status palette and date helpers. The inspected GitHub branch has older markup than the HP local WIP. The remote project Kanban opens an overlay for status moves and is project-only; don't assume this proves the local merged board or instant movement works. Verify actual local implementation and preserve all newer Batch 06.7 improvements.
2. Copy ExpandableWorkList.tsx, WorkViewBits.tsx, workModel.ts, and work-final.css into frontend/src/components/ (or integrate equivalents). Add mementos-work-final to the existing Projects/Tasks/Calendar work-view containers and their related overlay roots. Import work-final.css once after base styles. Remove only superseded style-pack selectors; don't layer two visual systems.
3. If Dashboard Final already installs Nunito via --font-ui, reuse it; otherwise copy the included fonts and soft-typography.css beside the existing typography entrypoint and import once, adjusting relative paths. Preserve logo/monospace, theme, status colors and all other pages. No font CDN.
4. Existing data-work-status/kind attrs should use workStatus(actualStatus) and project/task kind. Reuse actual statusPalette if already present. Visual aliases do not change stored statuses.
5. Use existing translated labels, real data, user permissions, callbacks, overlays and loaders. Adapt sample prop names to actual types. No dummy controls, hardcoded records, fake progress, or extra requests per task. All authorized actions, error/loading states, conflicts, inline edits, search, group filters, brand scope and role gating must survive.

## List: expandable project and task hierarchy
Replace the redundant project-only table/card gallery presentation with one expandable list, preserving all existing functions. Separate chevron controls expansion; project name opens existing editable overlay; task name opens TaskDrawer. Show project name, status, actual progress, count of visible tasks; nested rows are title, colored status dot, employee avatars and YY.MM.DD deadline. Add Task within each project opens existing project-preselected composer. Keep all required edit actions and authorized alternatives through projectActions/taskActions slots or existing overlays. Do not put buttons inside buttons. Keep existing assignee-group option on Tasks if needed; provide the project hierarchy as the grouped list, not duplicate visible copies. Respect filters and authorization: do not load hidden project details to populate orphan rows.

Example adapter (types/handlers must be mapped to local implementation):
```tsx
const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
const toggle = (id: string) => setExpanded(previous => {
  const next = new Set(previous);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
});
// Use already-authorized visible rows, including the current filters.
// Map each task's actual project.id, due_date, all assignees and overdue flag.
<ExpandableWorkList
  projects={mappedVisibleProjects}
  tasks={mappedVisibleTasks}
  expanded={expanded}
  onToggle={toggle}
  onOpenProject={openProject}
  onOpenTask={setOpenTask}
  canAddTask={canCreateTaskInProject}
  onAddTask={openExistingTaskComposerForProject}
  locale={locale === "en" ? "en" : "mn"}
/>
```
Keep expansion in parent page state so quiet saves and view switches don't reset it. Preserve current scroll and filter state; no reload. Do not fetch every project detail individually. Reuse existing listTasks or authorized project-task dataset. If task-only view has authorized tasks outside current project grouping, explicitly show them via showUngrouped when appropriate; don't expose unauthorized parents. Preserve actual avatar/photo component if present; WorkPeople is initials fallback. Missing progress is unknown, not 0. Keep existing project progress derived from Manager-approved tasks.

## Kanban (mixed projects and tasks)
Five fixed columns: Pending / Active / Reviewing / Upgrading / Finished. Bold project cards, light task cards, no repeated status badges on card. Use WorkColumnHeading and WorkCardContent inside existing card roots; do not replace draggable roots, event handlers or move menus. Keep real project/task IDs and actual status. Use:
```tsx
data-work-status={workStatus(row.status)}
data-work-kind="project" // or task
data-work-card
```
On existing column set data-work-status and actual data-work-drop="valid" only during legal drag. Use actual drag state for data-work-dragging. Maintain same-column ordering and cross-column state. Project/card title opens existing overlay, keep keyboard status fallback and touch support. Legal simple moves should reflect optimistically in <100ms, save through existing RPC, rollback on failure/conflict, update all dependent views without full-screen reset. For sensitive transitions use existing approval/revision confirmation or MFA; never bypass authority merely for speed. All five columns visible even when empty. If local mixed board does not exist yet, combine existing authorized project/task rows into each status using existing transition handlers, not a second board engine.

## Gantt
Year/month selectors; header shows only day numbers for selected month. Existing monthly geometry, TimelineRangeBar and ResourceScheduleBoard remain. Label project and indented assigned task rows beneath it, expand using shared project IDs where useful. Use WorkTimelineLabel inside actual bar and pass data-work-status/kind to actual bar root (extend presentation props if necessary). Project bar bold, task bar tinted. Keep explicit year/month, today marker, all real date range, resize handles, keyboard fallback and schedule permission. Drag body translates interval, resize handles change endpoints; preserve existing date clipping, constraints, stale-version/conflict checks and rollback. Avoid overriding layout-critical left/width/grid positioning. Retain resource/employee view where already supported, with task grouping or filter. No synthetic time slots.

## Calendar
Reuse existing ProjectCalendarView / CalendarPage, date range logic and drag targets. Project start/finish only as saturated milestones, both once when same day; task spans all inclusive scheduled dates with light status tint. Use WorkCalendarLabel in existing cal-chip button, pass actual data-work-status and kind. Keep existing month/week/day modes, year/month controls, existing events, holidays, start/finish meaning and access. Existing drag/drop reschedules via existing date API; tasks shift range preserving duration unless resizing; project start/end drop changes corresponding boundary with validation. Keep project/task IDs and existing scheduling restrictions; reject invalid dates and unauthorized changes. No render duplicates at month or week boundaries. No fake drag. Retain unscheduled-item handling.

## Project creation / task assignment
Keep integrated ProjectComposerView/ProjectIntakeForm and existing task drawer. No new wizard. Existing single overlay with X, editable fields, brand, date, budget, inline add tasks, searchable multi-assignee picker and deadline, save draft / submit for CEO approval. Keep fewer clicks without removing required validation, security or business rules. Reuse existing styles/components and current form handlers.

## Owner workflow is immutable
Pending project only activated by authorized CEO approval (including drag action with existing MFA); Super Admin permissions stay according to approved policy. Employees work only on approved projects. Shared task submitted by any assigned employee; Manager reviews; all approved tasks trigger project review; Manager review then CEO final; revision selected tasks reopen; CEO alone reopens finished projects; zero-task projects manually submit. Everyone's existing permitted actions, role/brand scoping, no self-approval where enforced, RLS, MFA, deadline proposals/Manager confirmation, recurrence, notifications and audit history stay. Do not modify database/RPC/schema or production. If an approved function is missing or broken, diagnose using current code, fix only within authorized scope and report any backend blocker; don't bypass auth.

## Verification
Run `node --experimental-strip-types --test workModel.test.mjs` using Node 22+ in this reference folder. The standalone helper tests cover status aliases, grouping/deduplication and progress.
Then run actual local typecheck/build and focused Playwright. Test List expand/collapse, title opens overlay, add task prefilled, assignment, save preserves expansion; Kanban project/task moves + persistence + rollback + approval gates; Gantt month/day display + resize/move + saved dates; Calendar milestones and full task spans + drag; real role access and progress; mobile 390px and desktop light/dark, no document overflow. Capture screenshots, report real PASS/FAIL and no fake acceptance. No deploy, production data or official domain changes.
