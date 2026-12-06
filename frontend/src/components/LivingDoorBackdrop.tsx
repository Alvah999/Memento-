import { useEffect, useRef } from "react";

/**
 * Soft interactive background for Living Door — pointer parallax + drifting haze.
 * Disabled under prefers-reduced-motion; does not block auth interactions.
 */
export function LivingDoorBackdrop() {
  const rootRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const targetRef = useRef({ x: 0.5, y: 0.42 });
  const currentRef = useRef({ x: 0.5, y: 0.42 });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) {
      root.dataset.motion = "off";
      return;
    }
    root.dataset.motion = "on";

    const parent = root.parentElement;
    if (!parent) return;

    const onMove = (event: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetRef.current = {
        x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
      };
    };

    const onLeave = () => {
      targetRef.current = { x: 0.5, y: 0.42 };
    };

    const tick = () => {
      const cur = currentRef.current;
      const tgt = targetRef.current;
      // Ease toward pointer (~150–180ms feel at 60fps).
      cur.x += (tgt.x - cur.x) * 0.08;
      cur.y += (tgt.y - cur.y) * 0.08;
      root.style.setProperty("--ld-mx", cur.x.toFixed(4));
      root.style.setProperty("--ld-my", cur.y.toFixed(4));
      rafRef.current = window.requestAnimationFrame(tick);
    };

    parent.addEventListener("pointermove", onMove, { passive: true });
    parent.addEventListener("pointerleave", onLeave);
    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      parent.removeEventListener("pointermove", onMove);
      parent.removeEventListener("pointerleave", onLeave);
      window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div ref={rootRef} className="living-backdrop" aria-hidden="true">
      <span className="living-backdrop-haze living-backdrop-haze-a" />
      <span className="living-backdrop-haze living-backdrop-haze-b" />
      <span className="living-backdrop-haze living-backdrop-haze-c" />
      <span className="living-backdrop-orb living-backdrop-orb-a" />
      <span className="living-backdrop-orb living-backdrop-orb-b" />
      <span className="living-backdrop-grid" />
    </div>
  );
}
