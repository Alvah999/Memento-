import { useEffect, useRef } from "react";

const lifetime = 1500;
const colors = ["66, 133, 217", "55, 183, 230", "133, 96, 210", "175, 151, 237"];
type Point = { x: number; y: number; at: number; color: string };

export function LivingDoorBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = canvas?.parentElement;
    const drawingContext = canvas?.getContext("2d");
    if (!canvas || !surface || !drawingContext) return;
    const context = drawingContext;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, frame = 0;
    let points: Point[] = [];
    let last: Point | undefined;
    let quietZones: DOMRect[] = [];
    let origin = surface.getBoundingClientRect();
    const clear = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      points = [];
      last = undefined;
      context.clearRect(0, 0, width, height);
    };
    const measure = () => {
      clear();
      origin = surface.getBoundingClientRect();
      width = surface.clientWidth;
      height = surface.clientHeight;
      const scale = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      quietZones = Array.from(surface.querySelectorAll("[data-ink-quiet]"), (element) => element.getBoundingClientRect());
    };
    function draw(now: number) {
      frame = 0;
      context.clearRect(0, 0, width, height);
      points = points.filter((point) => now - point.at < lifetime);
      for (const point of points) {
        const age = Math.max(0, (now - point.at) / lifetime);
        const radius = 41 + 23 * age;
        const ink = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
        const opacity = .24 * (1 - age) ** 2;
        ink.addColorStop(0, `rgba(${point.color}, ${opacity})`);
        ink.addColorStop(.47, `rgba(${point.color}, ${opacity * .55})`);
        ink.addColorStop(1, `rgba(${point.color}, 0)`);
        context.fillStyle = ink;
        context.fillRect(point.x - radius, point.y - radius, 2 * radius, 2 * radius);
      }
      for (const rect of quietZones) {
        context.clearRect(rect.left - origin.left - 20, rect.top - origin.top - 20, rect.width + 40, rect.height + 40);
      }
      if (points.length) frame = requestAnimationFrame(draw);
    }
    function move(event: PointerEvent) {
      if (reduced.matches || document.hidden || event.pointerType === "touch") return;
      if (quietZones.some((rect) => event.clientX >= rect.left - 20 && event.clientX <= rect.right + 20 &&
        event.clientY >= rect.top - 20 && event.clientY <= rect.bottom + 20)) return;
      const x = event.clientX - origin.left, y = event.clientY - origin.top;
      if (last && Math.hypot(x - last.x, y - last.y) < 13) return;
      const at = performance.now();
      last = { x, y, at, color: colors[Math.floor(at / 120) % colors.length] };
      points = [...points.slice(-27), last];
      if (!frame) frame = requestAnimationFrame(draw);
    }
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined;
    observer?.observe(surface);
    for (const element of surface.querySelectorAll("[data-ink-quiet]")) observer?.observe(element);
    measure();
    surface.addEventListener("pointermove", move, { passive: true });
    reduced.addEventListener("change", clear);
    document.addEventListener("visibilitychange", clear);
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    return () => {
      observer?.disconnect();
      surface.removeEventListener("pointermove", move);
      reduced.removeEventListener("change", clear);
      document.removeEventListener("visibilitychange", clear);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      clear();
    };
  }, []);

  return <canvas ref={canvasRef} className="living-backdrop" aria-hidden="true" />;
}
