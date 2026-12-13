# MEMENTOS — Project composer & assignment UI reference
Scope: only Create Project, inline task assignment, and reusable employee picker. Do not replace lifecycle or security code.

## Evidence and boundaries
Source inspected: Alvah999/Memento- integration/master-system, remote SHA a4a0344dc3236f419633565eb6e7d69521f453dc.
The HP working tree contains newer unpushed Batch 06.7 changes; those were not available for inspection. Adapt this reference to the latest local tree, never reset, replace a full existing page, or discard working code. This pack is source, not a deployed or browser-tested app.

The inspected intake already implements revision-checked draft autosave, a submission lock, server-side intake, scoped employee roster, project membership expansion and assignment types. It rendered each task as a multi-field block with collaborators hidden in details. The new presentation exposes the essential row fields and employee selection directly, hiding advanced fields without deleting them.

## Install/reference
Copy the two files into frontend/src/components/ (or compare and selectively merge into the current equivalent components):
- ProjectComposerView.tsx
- project-composer.css

No new dependency: React, React DOM and lucide-react are already dependencies. It imports the existing AssignmentPerson, IntakeTask and ProjectIntake types. All CSS is scoped and uses the existing MEMENTOS variables (--accent, --surface, --ink, --line, --radius-sm/md, --space-*). No new theme, fonts, global design resets or hardcoded accent colors.

## Integration contract — important
1. Keep the existing ProjectIntakeForm state, normalized draft, queued flush(), submit/send(), close(), server validation, permission/roster loading, error handling and project-created callback. Do not rewrite them or alter RPC payloads. Retain the current Modal or WorkspaceOverlay shell; use its X closure/focus handling and flush pending saves before closing. If the shell's close control says "Хаах", use an X with accessible label in this composer only. Do not create nested dialogs. Keep the form scroll/focus and user language settings. The reference scopes a wider shell to this view only.
2. Render ProjectComposerView inside that shell. It is a controlled presentation, not a second form or a separate database workflow. Do not wrap it in another form. Map existing integration as follows:
   - draft = current loaded draft
   - brands = authorized brands
   - people = current brand-scoped eligible employee roster
   - managers = authorized manager roster (do not fall back to an arbitrary employee)
   - managerId = validated current selected manager
   - edit = existing edit(patch)
   - onBrandChange = existing brand change handler (retain its assignment clearing behavior; ensure users are warned when changing brand would clear selected assignments)
   - onChange = existing changeTask(key,patch)
   - onAdd = existing appendTask() (focus new row's .pc-task-title, not its checkbox; only add after current row title is nonempty)
   - onRemove = existing remove handler (preserve child task reparent logic)
   - onDuplicate = existing duplicate handler; generate fresh key, copy checklist entries, preserve parent relationship, do not duplicate children implicitly
   - onReorder = existing reorder(source,before) semantics
   - onSubmit = existing send(event)
   - canAssign = existing permission helper; never assume access by UI alone
   - submitting = existing submit lock state
   - saveState = actual saved/saving/dirty/error state; do not claim saved before server resolves. idle = unsaved/initial
   - error = actual draft or submit error; onRetry calls existing safe retry/flush (never discard local changes silently)
   - renderDetails = existing per-task advanced fields only: priority, start, description, estimate, parent, checklist, recurrence if supported, etc. Remove duplicate assignee/title/deadline controls. Approved workflow does not require mandatory submission text/attachment; keep attachments optional.
   - extraFields = existing advanced project inputs including contract revenue, recurrence, members, attachments, authorized priority controls if supported. Never drop fields required by current implementation. Keep expense budget separate from contract revenue.
   - locale = actual MN/EN setting. Translate through current i18n catalog if preferred; don't add a second localization system.
3. AssigneePicker is also reusable on Add Task and existing task rows/detail views. The component uses controlled selected IDs, supports search and immediate change, doesn't call RPC itself. Keep the existing primary assignee plus collaborators schema (assignmentPatch helper preserves existing primary if still selected). For saved tasks, wire into the current authorized assignment RPC path with serialized optimistic updates, rollback on failure, query invalidation and auditing. If primary and collaborators require separate RPC calls, reconcile both safely (prefer existing atomic operation if available). Never send unauthorized roster IDs. Employee can create/assign to themselves only, Manager/CEO/SA have authorized assignment rights. Deadline proposal rules still apply for CEO/Employee, Manager/SA directly set dates. Do not introduce a new permission interpretation.
4. Bulk assignment is additive (keeps existing assignees); explicitly show this in UI if needed. A single bulk Apply is intentional to prevent accidental many-row writes. When the primary assignee is removed, the first remaining selected person is proposed as primary; existing business validation and audit rules must approve the change.
5. Date cells display YY.MM.DD when not being edited. Native picker edit uses user's OS format; data remains ISO YYYY-MM-DD (no UTC shifts). Preserve dates within project limits. Server validation is authoritative. The example validates required intake fields; reconcile with the current approved zero-task/manual review workflow and existing validators. Do not force a project to have tasks to submit.

## Cursor execution prompt
Use this reference to polish only Create Project + Add Task + inline assignment in the present working tree. Reuse current logic and dependencies; do not blindly paste over good local Batch 06.7 code. Implement the compact editable table with searchable multi-select, add-row focus, bulk assignment, detail disclosure, genuine save reporting, and responsive layout. Keep the exact MEMENTOS visual design and current app language. Keep all approved project/task rules intact.

## Browser acceptance (actual local data; synthetic accounts)
- Manager opens composer at /projects: no navigation, X closes after safe draft flush.
- Enter project name, select brand, dates, budget; type first task, press Enter, focus moves to next task name.
- Assign two employees by opening ONE employee cell and toggling both from search results. Selection is visible as avatars/count, no second modal.
- Bulk-add an employee to two selected rows without removing existing people. Duplicate, reorder using pointer and keyboard, remove a draft row.
- Expand advanced fields and confirm prior fields/functions remain available.
- Close/reopen and verify same draft data; deliberately fail a save and confirm visible error plus retry without data loss.
- Submit to CEO once; verify exactly one Pending project, correct assignments and budget persisted.
- Open /tasks and reassign authorized existing task inline; verify My Tasks and Dashboard update without page reload. Employee self-assignment only.
- Screenshot desktop and 390px mobile for all supported themes; no clipping, horizontal page scroll, portal behind overlay, missing footer or broken focus. Test mobile row reorder alternative; Escape closes picker/date edit before closing parent.
- Run typecheck/build and targeted existing Playwright tests; add assertions for new interaction. No production changes.

## Verification limitations
The source was prepared against verified remote types/styles, but not compiled against the newer unpushed local branches and not visually tested in the actual app. Cursor must adapt and run acceptance before calling this complete. No app source or production data has been modified by this pack.
