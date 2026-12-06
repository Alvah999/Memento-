import { useEffect, useRef } from "react";

/** Decorative architecture: motion is isolated from authentication and React rendering. */
export function LivingDoorBackdrop() {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(any-pointer: fine)");
    const rest = { x: .5, y: .42 };
    const target = { ...rest };
    const current = { ...rest };
    let frame = 0;
    let last = 0;
    let bounds = parent.getBoundingClientRect();
    const refreshBounds = () => { bounds = parent.getBoundingClientRect(); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refreshBounds);
    observer?.observe(parent);
    const allowed = () => !reduced.matches && fine.matches && !document.hidden;
    const paint = () => {
      root.style.setProperty("--ld-mx", current.x.toFixed(4));
      root.style.setProperty("--ld-my", current.y.toFixed(4));
    };
    function stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }
    function tick(now: number) {
      frame = 0;
      if (!allowed()) { stop(); return; }
      const dt = last ? Math.min(now - last, 64) : 16.67;
      last = now;
      const alpha = 1 - Math.exp(-dt / 105);
      current.x += (target.x - current.x) * alpha;
      current.y += (target.y - current.y) * alpha;
      if (Math.abs(target.x - current.x) + Math.abs(target.y - current.y) < .0008) {
        Object.assign(current, target);
        paint();
        last = 0;
        return;
      }
      paint();
      frame = requestAnimationFrame(tick);
    }
    function start() {
      if (!frame && allowed()) { last = 0; frame = requestAnimationFrame(tick); }
    }
    function reset() { Object.assign(target, rest); start(); }
    function move(event: PointerEvent) {
      if (!allowed() || event.pointerType === "touch" || !bounds.width || !bounds.height) return;
      target.x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
      target.y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
      start();
    }
    function sync() {
      stop();
      root.dataset.motion = reduced.matches || !fine.matches ? "off" : "on";
      root.dataset.visible = document.hidden ? "no" : "yes";
      Object.assign(target, rest);
      Object.assign(current, rest);
      paint();
      if (!document.hidden) refreshBounds();
    }
    sync();
    parent.addEventListener("pointermove", move, { passive: true });
    parent.addEventListener("pointerleave", reset);
    window.addEventListener("resize", refreshBounds, { passive: true });
    window.addEventListener("scroll", refreshBounds, { passive: true, capture: true });
    document.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    fine.addEventListener("change", sync);
    return () => {
      stop();
      observer?.disconnect();
      parent.removeEventListener("pointermove", move);
      parent.removeEventListener("pointerleave", reset);
      window.removeEventListener("resize", refreshBounds);
      window.removeEventListener("scroll", refreshBounds, true);
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
      fine.removeEventListener("change", sync);
    };
  }, []);

  return (
    <div ref={rootRef} className="living-backdrop" aria-hidden="true">
      <div className="ld-architecture-foundation" />
      <svg className="ld-architecture-perspective" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="1">
          <path d="M0 0L490 280V650L0 900M1440 0L950 280V650L1440 900M490 280H950M490 650H950" />
          <path d="M0 740L490 650M1440 740L950 650M0 820L580 650M1440 820L860 650M360 900L650 650M1080 900L790 650" />
          <path d="M0 120L490 320M1440 120L950 320M0 240L490 360M1440 240L950 360" />
        </g>
      </svg>
      <div className="ld-architecture-light"><span /></div>
      <div className="ld-architecture-form ld-architecture-form-left"><span /></div>
      <div className="ld-architecture-form ld-architecture-form-right"><span /></div>
      <div className="ld-architecture-arc" />
      <div className="ld-architecture-reflection" />
      <svg className="ld-architecture-grain" width="100%" height="100%" focusable="false">
        <filter id="ld-architecture-noise"><feTurbulence type="fractalNoise" baseFrequency=".78" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#ld-architecture-noise)" />
      </svg>
    </div>
  );
}
