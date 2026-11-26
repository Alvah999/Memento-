type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  layer: number;
};

type Wake = { x: number; y: number; life: number; r: number };

export type UniverseHandle = {
  destroy: () => void;
  setPointer: (x: number, y: number) => void;
};

/**
 * Full-viewport atmospheric field: radial wash, purple liquid folds (3 parallax
 * layers), translucent membranes, topographic contours, floating particles,
 * and pointer fluid wakes.
 */
export function startUniverseCanvas(
  canvas: HTMLCanvasElement,
  opts: { reducedMotion?: boolean } = {},
): UniverseHandle {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { destroy: () => undefined, setPointer: () => undefined };
  }

  const reduced = !!opts.reducedMotion;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let raf = 0;
  let running = true;
  let t0 = performance.now();
  let pointer = { x: 0.5, y: 0.5 };
  const wakes: Wake[] = [];
  let particles: Particle[] = [];

  function seedParticles() {
    const count = reduced ? 18 : Math.round(48 + (w * h) / 38000);
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.18,
      vy: -0.08 - Math.random() * 0.22,
      r: 0.8 + Math.random() * 2.4,
      a: 0.12 + Math.random() * 0.35,
      layer: Math.floor(Math.random() * 3),
    }));
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    seedParticles();
  }

  function foldPath(layer: number, time: number, parallax: number) {
    const px = (pointer.x - 0.5) * parallax * 40;
    const py = (pointer.y - 0.5) * parallax * 28;
    const amp = 28 + layer * 18;
    const yBase = h * (0.28 + layer * 0.18);
    ctx!.beginPath();
    ctx!.moveTo(-40, h + 40);
    for (let x = -40; x <= w + 40; x += 18) {
      const n1 = Math.sin(x * 0.0045 + time * (0.35 + layer * 0.08) + layer);
      const n2 = Math.sin(x * 0.011 - time * 0.22 + layer * 1.7);
      const y = yBase + n1 * amp + n2 * (amp * 0.45) + py;
      ctx!.lineTo(x + px, y);
    }
    ctx!.lineTo(w + 40, h + 40);
    ctx!.closePath();
  }

  function drawMembranes(time: number) {
    for (let i = 0; i < 3; i++) {
      const cx = w * (0.22 + i * 0.28) + Math.sin(time * 0.2 + i) * 30;
      const cy = h * (0.35 + (i % 2) * 0.18) + Math.cos(time * 0.16 + i) * 24;
      const rx = 90 + i * 40;
      const ry = 50 + i * 18;
      const g = ctx!.createRadialGradient(cx, cy, 8, cx, cy, rx);
      g.addColorStop(0, "rgba(255,255,255,0.55)");
      g.addColorStop(0.45, "rgba(234,228,252,0.28)");
      g.addColorStop(1, "rgba(112,70,232,0)");
      ctx!.fillStyle = g;
      ctx!.beginPath();
      ctx!.ellipse(cx, cy, rx, ry, Math.sin(time * 0.1 + i) * 0.4, 0, Math.PI * 2);
      ctx!.fill();
    }
  }

  function drawTopo(time: number) {
    ctx!.save();
    ctx!.strokeStyle = "rgba(112,70,232,0.08)";
    ctx!.lineWidth = 1;
    const cx = w * 0.5 + (pointer.x - 0.5) * 40;
    const cy = h * 0.48 + (pointer.y - 0.5) * 30;
    for (let i = 1; i <= 8; i++) {
      const r = 40 + i * 38 + Math.sin(time * 0.3 + i) * 4;
      ctx!.beginPath();
      ctx!.ellipse(cx, cy, r * 1.15, r * 0.72, 0.15, 0, Math.PI * 2);
      ctx!.stroke();
    }
    ctx!.restore();
  }

  function drawParticles(dt: number) {
    for (const p of particles) {
      if (!reduced) {
        p.x += p.vx * (1 + p.layer * 0.4) * dt * 60;
        p.y += p.vy * (1 + p.layer * 0.25) * dt * 60;
        p.x += (pointer.x * w - p.x) * 0.0004 * (3 - p.layer);
        if (p.y < -10) {
          p.y = h + 10;
          p.x = Math.random() * w;
        }
        if (p.x < -10) p.x = w + 10;
        if (p.x > w + 10) p.x = -10;
      }
      ctx!.beginPath();
      ctx!.fillStyle = `rgba(112,70,232,${p.a})`;
      ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx!.fill();
    }
  }

  function drawWakes(dt: number) {
    for (let i = wakes.length - 1; i >= 0; i--) {
      const wake = wakes[i];
      wake.life -= dt;
      wake.r += dt * 46;
      if (wake.life <= 0) {
        wakes.splice(i, 1);
        continue;
      }
      const alpha = wake.life * 0.22;
      ctx!.beginPath();
      ctx!.strokeStyle = `rgba(91,53,201,${alpha})`;
      ctx!.lineWidth = 2;
      ctx!.arc(wake.x, wake.y, wake.r, 0, Math.PI * 2);
      ctx!.stroke();
    }
  }

  function frame(now: number) {
    if (!running) return;
    const time = (now - t0) / 1000;
    const dt = Math.min(0.033, (now - (frame as unknown as { last?: number }).last!) || 0.016);
    (frame as unknown as { last?: number }).last = now;

    const bg = ctx!.createRadialGradient(w * 0.5, h * 0.35, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    bg.addColorStop(0, "#FFFFFF");
    bg.addColorStop(0.45, "#F8F6FF");
    bg.addColorStop(1, "#EAE4FC");
    ctx!.fillStyle = bg;
    ctx!.fillRect(0, 0, w, h);

    // Soft violet corner wash
    const corner = ctx!.createRadialGradient(w * 0.92, h * 0.08, 20, w * 0.92, h * 0.08, w * 0.55);
    corner.addColorStop(0, "rgba(112,70,232,0.14)");
    corner.addColorStop(1, "rgba(112,70,232,0)");
    ctx!.fillStyle = corner;
    ctx!.fillRect(0, 0, w, h);

    drawTopo(time);
    drawMembranes(time);

    const folds = [
      { layer: 0, parallax: 0.35, color: "rgba(112,70,232,0.07)" },
      { layer: 1, parallax: 0.7, color: "rgba(91,53,201,0.09)" },
      { layer: 2, parallax: 1.1, color: "rgba(62,31,153,0.08)" },
    ];
    for (const fold of folds) {
      foldPath(fold.layer, reduced ? 0 : time, fold.parallax);
      ctx!.fillStyle = fold.color;
      ctx!.fill();
    }

    drawParticles(reduced ? 0 : dt);
    if (!reduced) drawWakes(dt);

    raf = requestAnimationFrame(frame);
  }

  let lastWake = 0;
  function setPointer(clientX: number, clientY: number) {
    pointer = { x: clientX / Math.max(1, w), y: clientY / Math.max(1, h) };
    if (reduced) return;
    const now = performance.now();
    if (now - lastWake > 48) {
      lastWake = now;
      wakes.push({ x: clientX, y: clientY, life: 0.7, r: 8 });
      if (wakes.length > 18) wakes.shift();
    }
  }

  const onMove = (e: PointerEvent) => setPointer(e.clientX, e.clientY);
  const onResize = () => resize();

  resize();
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("resize", onResize);
  raf = requestAnimationFrame(frame);

  return {
    setPointer,
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
    },
  };
}
