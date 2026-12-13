/** UI intent only. Never calls an API or grants permissions. */
export type WorkOverlayIntent =
  | { kind: "project-create" }
  | { kind: "project-detail"; projectId: string }
  | { kind: "task-create"; projectId: string }
  | { kind: "task-detail"; taskId: string };
export const addProjectTask = (projectId: string): Extract<WorkOverlayIntent, { kind: "task-create" }> => {
  if (!projectId.trim()) throw new Error("Parent project is required");
  return { kind: "task-create", projectId };
};
export function toggleSelection(ids: readonly string[], id: string): string[] {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!id) return unique;
  return unique.includes(id) ? unique.filter(value => value !== id) : [...unique, id];
}
export function assignmentSelection(previousPrimary: string, ids: readonly string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  const primary = unique.includes(previousPrimary) ? previousPrimary : unique[0] ?? "";
  return { primary, collaborators: unique.filter(id => id !== primary) };
}
