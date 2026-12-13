import { Folder, CircleCheck } from "lucide-react";

/** Category only; never implies completion or permission. Unknown types render nothing. */
export function WorkTypeIcon({ kind, inherit = false, size = 16 }: {
  kind: string;
  inherit?: boolean;
  size?: number;
}) {
  const Icon = kind === "project" ? Folder : kind === "task" ? CircleCheck : null;
  if (!Icon) return null;
  return <Icon className="mfp-type-icon" data-work-type-icon={kind}
    data-inherit-color={inherit || undefined} size={size} strokeWidth={1.9}
    aria-hidden="true" focusable="false" />;
}

/** Use only for recognized internal notification destinations, not message-text guesses. */
export function workKindFromUrl(url?: string | null): "project" | "task" | undefined {
  if (!url || !url.startsWith("/") || url.startsWith("//")) return;
  const [path, query = ""] = url.split("#")[0].split("?");
  const params = new URLSearchParams(query);
  if (path === "/projects" && params.get("project") || /^\/projects\/[^/]+$/.test(path)) return "project";
  if (path === "/tasks" && params.get("task") || /^\/tasks\/[^/]+$/.test(path)) return "task";
}
