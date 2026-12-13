# MEMENTOS — Final editable project/task popup cards

Use after Final Dashboard and Projects/Tasks visual packs. Compact document-style layout, existing Nunito and MEMENTOS theme. Do not copy another product's interface. This package complements the existing project composer, it does not replace its proven draft and approval handlers.

## Integration
1. Inspect latest local Projects.tsx, Tasks.tsx, ProjectIntakeForm, ProjectComposerView (if already integrated), WorkspaceOverlay/Modal, InlineField, permission helpers, date/assignment/recurrence and upload handlers. Remote evidence: Projects.tsx embeds ProjectDetailPage in WorkspaceOverlay; Tasks.tsx has task creation Modal and TaskDrawer; ProjectIntakeForm owns draft saves and submit. Local newer branch may differ. Do not reset or overwrite current work.
2. Copy WorkDocument.tsx, work-document.css and overlayIntent.ts into frontend/src/components/. Import the document CSS once. It uses existing theme tokens and --font-ui from Dashboard Final. Keep existing WorkspaceOverlay/Modal shell and X, title label, focus management, Escape behavior and safe close/flush. No nested dialog or nested form; use document content inside the shell. Use existing InlineField for saved fields; it owns editing concurrency and validated save. Ensure ISO date-only values display as YY.MM.DD when not editing with existing formatter; native inputs may follow OS formatting while editing.
3. Use ProjectDocument for project create/detail and TaskDetailDocument for saved tasks. Pass existing React controls directly to props (title, status, dates, people, budget, recurrence, description, attachments, footer, optional). Nothing replaces authorization or save behavior. For project create keep existing ProjectIntakeForm form and use DocumentTitleInput name="name", existing brand/manager/date/budget fields, inline task rows and current submit. Preserve ProjectComposerView's existing task row table, multi-picker and keyboard-add if installed; restyle rather than replacing it. Use the existing ProjectComposerView if it already meets the approved design. Add task row and focus new title without leaving project. For detail render existing inline controls, action buttons and exact progress. Collapse only optional advanced data, not required validation, errors, pending approvals or consequential actions. Preserve all existing tabs or link routes (finance, calendar, files, members, approvals, activity, chat). If moving tabs into a More disclosure, keep active selection and one-click navigation; retain access to each original action. Finance only where already authorized. Retain uploaded file/link action and existing downloads, no mock upload.
4. Use TaskComposerDocument for new task when parent project is preselected, including inline title, searchable multi-assignee, dates, recurrence, description and attachments. If standalone Tasks page permits selecting project, retain existing project selector above the form or via an existing field; do not change project silently. The example controlled picker and form can be replaced by current local equivalent with same appearance. Keep primary assignee + collaborators, required title/deadline, manager deadline confirmation, employee self-assignment only, actual recurrence and expense/estimate fields. Existing create handler may use FormData; name=project_id/title/primary_assignee_id/start_date/due_date/description/collaborator_ids are presentation mappings; reconcile against actual current payload, validate selected employees with authorized roster and never introduce a new RPC. Remember disabled fields are omitted by native FormData; read controlled values if authorized/defaulted and needed. Do not let hidden optional disclosure swallow required inputs or invalid fields: put required fields in requiredFields. Attachments use existing queued upload flow; if only after task exists, preserve that action and don't send uploads before the real record exists. Keep permissions, MFA, validation, pending-save status and retries.
5. DocumentAssignees selects multiple people in one opening, with search, outside-click dismiss, keyboard Escape and initial avatars. Existing photo/roster picker may be used instead. Selection is controlled. For draft creation update local state. For persisted tasks preserve actual serialized assignment mutation and rollback; avoid separate out-of-order saves. Preserve primary where possible; no unauthorized employee IDs. No new business policy.
6. Keep only one primary action appropriate to role/status on the bottom, secondary authorized actions visible or in contextual menu. Create/submit actions remain explicit; existing autosave may be reused for draft and inline edits only. Real saving, failure, offline, conflict and retry messages must remain. Preserve focus, scroll and selected project on close; X/Escape must flush queued saves where already supported. No automatic approval.

## Fix wrong popup from expandable List
Actual user reports List + Add Task opens ProjectDetailPage. Separate intents; never reuse openProject for Add Task. The included overlayIntent helper provides typed intent, not permission.
```tsx
const [intent,setIntent] = useState<WorkOverlayIntent|null>(null);
<ExpandableWorkList
  {...existingScopedProps}
  onOpenProject={id=>setIntent({kind:"project-detail",projectId:id})}
  onOpenTask={id=>setIntent({kind:"task-detail",taskId:id})}
  onAddTask={id=>setIntent(addProjectTask(id))}
  canAddTask={existingCanCreateInProject}
/>
```
Render exactly one existing appropriate overlay for selected intent. For task-create use its real task composer, parent ID from clicked project, scoped roster and current create callback. If inside project detail, use the existing inline composer or a single overlay whose return state restores parent. Do not open ProjectDetailPage in place of TaskComposer. For task creation success, close composer and update existing project/task list and progress through existing refresh/cache; do not reset expanded project, filters, brand or scroll. Cancel should not create data. Use existing permissions before rendering and on server. Existing task/project clicks continue to open details.

## Example detail composition (adapt current live controls)
```tsx
<ProjectDocument title={existingInlineTitle} context={brandName}
  status={existingStatus} dates={existingInlineDates}
  budget={allowedFinance ? existingBudgetControl : undefined}
  progress={project.progress} description={existingInlineDescription}
  taskRows={existingTaskRows} onAddTask={allowedAddTask ? openExistingTaskComposer : undefined}
  attachments={existingAttachmentControls} optional={existingAdvancedSections}
  footer={existingAuthorizedActions} locale={locale}/>
```
Do not invent variables/API or duplicate forms. TaskDetailDocument has analogous slots for live title, dates, people, recurrence, priority, description, attachments and actions.

## Acceptance
- Run `node --experimental-strip-types --test overlayIntent.test.mjs` in this folder (Node 22+).
- /projects: List Add Task opens actual form with correct parent, not project details; add multiple people in one selector; save once; close and remain on expanded project; no page reload. Test cancel and invalid date/title/permission failure.
- Create project from existing intake: inline tasks and multi-assignees, budget and date edit, draft save, safe close/reopen, submit once to CEO. No duplicated links, panels or buttons.
- Open both project and task details from List/Kanban/Gantt/Calendar and Dashboard: same visual system; existing authorized inline edits, scheduling, approvals, attachments, recurrence scope, task reviews and revisions remain functional.
- RBAC/MFA/RLS unchanged. Test Manager/CEO/Employee/Super Admin using synthetic local accounts, brand scoping, no unauthorized finance, no approval bypass. Check desktop and 390px, keyboard and dark mode; close X visible, Escape closes picker before dialog, no clipping.
- Typecheck, build, targeted Playwright; report actual pass/fail and blockers. No production changes, deployment, migration or broad refactor.

Standalone helper tests are verified in this package. The React components are presentation references for the latest local repo, not already integrated or compiled against it.
