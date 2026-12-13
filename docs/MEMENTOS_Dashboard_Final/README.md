# MEMENTOS Dashboard — FINAL owner visual reference

Supersedes all earlier dashboard UI ZIPs. Keep the existing MEMENTOS shell. The normal Dashboard has exactly: greeting → My Work → Projects → Requests. No date in the greeting, notes, attendance widget, statistic cards, filters, separate task section, notifications widget or unrelated shortcuts. Essential loading/error messages and security dialogs still appear when needed. Existing shell navigation and notifications remain.

## Install (Cursor)
- Inspect current local Dashboard.tsx, authz, data, task list, project list, existing request inboxes, overlays and theme. Do not overwrite newer Batch 06.7 changes. Use actual source and keep existing local edits.
- Copy DashboardFinal.tsx, dashboardPriority.ts, dashboard-final.css, soft-typography.css and fonts/ into frontend/src/components/. Keep the licensed font files together with OFL.txt. Use the new shared --font-ui token across the existing app, not logo/monospace; import after existing typography rules or merge it into the existing typography entrypoint, adjusting font paths. Remove only superseded Dashboard styles/imports. No new dependencies.
- Use the real existing greeting, Asia/Ulaanbaatar day, localized labels, scoped personal tasks and relevant projects. Example below uses identifiers present in the inspected GitHub Dashboard. Retain TaskDrawer, ProjectDetailPage, WorkspaceOverlay and other existing overlay/refresh handlers outside the component.

```tsx
<DashboardFinal
  greeting={me ? greeting + ", " + me.name : t("nav.dashboard")}
  today={today}
  getToday={getCurrentAppDay} // define a stable function using toZonedDateTimeInput(new Date().toISOString()).day
  locale={locale === "mn" ? "mn" : "en"}
  tasks={scopedTasks}
  projects={visibleProjects}
  requests={pendingDashboardRequests}
  onOpenTask={setOpenTask}
  onOpenProject={setOpenProject}
  loading={loading}
  error={error}
  requestsLoading={requestLoading} // actual existing request load state
  requestsError={requestError} // actual existing request fetch error
/>
```

Use the app's existing brand/role scope, RLS, MFA and authenticated RPCs. The component accepts authorized data only; it never loads, writes or approves anything itself.

## 1. My Work
One list of unique unfinished assigned tasks. Order by date (earliest deadline first) irrespective of task lifecycle. Red: overdue/today. Yellow: 1–3 calendar days. Green: 4+ days. Missing/invalid deadline: neutral and last (never invent a date). The 3-day boundary is a presentation default from the agreed visual design discussion; do not change stored task priority or create a database policy. Reuse existing date-only helpers and scheduling timezone; if local source returns timestamps rather than ISO date-only strings normalize them using existing timezone helper. Completed/archived tasks are excluded; review/revision remain visible if assigned. Map actual terminal/archived status variants in the latest source without modifying lifecycle. Re-sort on new task data, deadline edits, day rollover and focus. Use YY.MM.DD. Click row → existing task overlay; close X → same Dashboard. No extra filter clicks, no navigation away. Screen reader label includes urgency and due date. Keep names distinguishable via existing project context if duplicate titles would cause ambiguity.

## 2. Projects
Use existing visibleProjects scope (brand + authorization + relevance). Existing server-backed completion percentage (Manager-approved tasks / total as implemented), no recomputation or dummy records. Show only project name and progress; null/unknown is an em dash, not 0. Open existing project overlay. Refresh project/task information through existing callbacks after edits; no hard reload. Do not expose unauthorized or archived projects.

## 3. Requests
Use actual pending requests requiring the signed-in user's action. Existing remote Dashboard loads task approvals via listApprovals() gated by canDecideApprovals(me); approvals screen filters by brand. Map authorized pending rows to DashboardRequest, for example:
```tsx
const taskRequests = decisions
  ? approvals.filter(row => matches(row.task.project.brand)).map(row => ({
      id: "task:" + row.id, title: row.task.title, href: "/approvals"
    }))
  : [];
```
The remote Approvals.tsx does not provide a per-request route or existing detail overlay; use the current local overlay if present, else the existing approvals route. Never invent a deep link or grant broader access. Merge real existing project approvals, leave/travel, attendance corrections, purchases, or other pending request inbox records ONLY if the current user is permitted to review that stage and the existing API supports it. Keep the actual CEO/Manager/Super Admin stage checks and self-approval restrictions; employee-submitted requests waiting for another role are not actionable inbox rows. Inspect existing attendanceRequestInbox/other request APIs and use the actual page/action, current pending statuses and permission checks. Prefix IDs by source and deduplicate. Use existing authorized onOpen or route, no direct approval from a Dashboard row. If a source is not supported locally, report it, don't simulate it. Request fetch failure shows real error, not a misleading zero. Retain authorized request data when refreshing and don't combine role scopes. No fake data in app. The included preview is sample-only and must stay out of app bundle.

## Preserve everything else
Only simplify Dashboard and apply the explicitly requested font token. Remove unrelated widgets from Dashboard rendering, not feature code, stored data, existing routes, APIs, migrations, policies or other pages. Attendance remains available in its existing module, notifications in the shell. Retain PersonalNote functionality/storage unchanged; if Dashboard was its sole UI, expose the existing component on an appropriate existing personal/settings surface with minimal UI change, or report an access blocker if no existing suitable surface. Do not silently delete saved notes or their editing capability. Keep permissions, project/task workflow, layouts, purple theme, theme toggle, MFA, official domains and deployment settings. Do not modify production, database or data. Do not change business priorities or status palette. Avoid unrelated refactors.

## Acceptance / quick verification
- Run `node --experimental-strip-types --test dashboardPriority.test.mjs` from this reference folder using Node 22+; if needed use the project's existing test runner. Standalone helper tests are included.
- Test actual localhost with seeded authorized roles: red/yellow/green ordered by due date; done/archived not shown; duplicate/shared task once; missing deadline last; after save or review status and progress refresh.
- User clicks task/project name once → existing overlay opens and edits save; X closes, no full-page reload. Requests open the valid existing action surface and respect permission/brand/stage. No requests or widgets visible beyond intended content except loading/errors.
- Verify MN/EN, 390px and desktop, keyboard focus and dark theme; rounded Nunito font with Mongolian Ө/Ү. No extra badges, filters, stats, card grid or invented labels.
- Confirm existing attendance, notifications, notes, task/project and request flows retain functionality. Run typecheck, build and focused E2E. Report actual pass/fail evidence and blockers. No deploy or production change.
