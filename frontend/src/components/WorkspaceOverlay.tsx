import { useEffect, useRef, type ReactNode } from "react";

export function WorkspaceOverlay({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const restore = useRef<HTMLElement | null>(null);

  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    restore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (closeRef.current?.closest(".workspace-overlay-card")?.querySelector(".modal-back")) return;
      close.current();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      restore.current?.focus();
    };
  }, []);

  return (
    <div className="workspace-overlay" onMouseDown={onClose}>
      <div
        className={`workspace-overlay-card${wide ? " is-wide" : ""} wd-overlay-shell`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          className="workspace-overlay-close btn ghost"
          aria-label="Хаах"
          onClick={onClose}
        >
          ×
        </button>
        {children}
      </div>
    </div>
  );
}
