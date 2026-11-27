export type GatekeeperMode =
  | "arrival_wave"
  | "idle"
  | "email"
  | "password"
  | "visible"
  | "hover"
  | "loading"
  | "error"
  | "welcome_reach"
  | "welcome_pull"
  | "welcome_bow"
  | "welcome_enter";

export type GatekeeperAuthVariant = "login" | "register";

export type GatekeeperApi = {
  setMode: (mode: GatekeeperMode) => void;
  setAuthVariant: (variant: GatekeeperAuthVariant) => void;
  showLoading: () => void;
  showError: () => void;
  playWelcome: (firstName: string) => Promise<void>;
  resetIdle: () => void;
  destroy: () => void;
};

export type GatekeeperOptions = {
  variant?: GatekeeperAuthVariant;
};

type Rig = {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  handLRot: number;
  handRRot: number;
  lfx: number;
  lfy: number;
  rfx: number;
  rfy: number;
  bodyX: number;
  bodyY: number;
  bodyTilt: number;
  bodyScaleX: number;
  bodyScaleY: number;
  eyeLx: number;
  eyeLy: number;
  eyeRx: number;
  eyeRy: number;
  blinkAmount: number;
  squintAmount: number;
  widenAmount: number;
  browLOffset: number;
  browROffset: number;
  mode: GatekeeperMode;
  idleMode: string;
  isTypingLocked: boolean;
};

function solveIK(x0: number, y0: number, tx: number, ty: number, L1: number, L2: number, flip: boolean) {
  let dx = tx - x0;
  let dy = ty - y0;
  let d = Math.hypot(dx, dy);
  const maxD = L1 + L2 - 0.5;
  const minD = Math.abs(L1 - L2) + 4;
  if (d > maxD) d = maxD;
  if (d < minD) d = minD;
  const baseAngle = Math.atan2(dy, dx);
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const angleA = Math.acos(cosA);
  const theta = flip ? baseAngle - angleA : baseAngle + angleA;
  return {
    jx: x0 + Math.cos(theta) * L1,
    jy: y0 + Math.sin(theta) * L1,
    ex: x0 + Math.cos(baseAngle) * d,
    ey: y0 + Math.sin(baseAngle) * d,
  };
}

/** Colinear hip → knee → foot so legs read as straight posts, not bow-legged IK. */
function solveStraightLimb(x0: number, y0: number, tx: number, ty: number, L1: number, L2: number) {
  const ratio = L1 / (L1 + L2);
  return {
    jx: x0 + (tx - x0) * ratio,
    jy: y0 + (ty - y0) * ratio,
    ex: tx,
    ey: ty,
  };
}

function capsulePath(ax: number, ay: number, bx: number, by: number, ra: number, rb: number) {
  const ang = Math.atan2(by - ay, bx - ax);
  const nx = -Math.sin(ang);
  const ny = Math.cos(ang);
  const aL = [ax + nx * ra, ay + ny * ra];
  const aR = [ax - nx * ra, ay - ny * ra];
  const bL = [bx + nx * rb, by + ny * rb];
  const bR = [bx - nx * rb, by - ny * rb];
  return `M ${aL[0].toFixed(1)} ${aL[1].toFixed(1)}
    L ${bL[0].toFixed(1)} ${bL[1].toFixed(1)}
    A ${rb} ${rb} 0 0 0 ${bR[0].toFixed(1)} ${bR[1].toFixed(1)}
    L ${aR[0].toFixed(1)} ${aR[1].toFixed(1)}
    A ${ra} ${ra} 0 0 0 ${aL[0].toFixed(1)} ${aL[1].toFixed(1)} Z`;
}

function buildTaperedLimb(
  x0: number, y0: number, jx: number, jy: number, ex: number, ey: number,
  r0: number, r1: number, r2: number,
) {
  const d = `${capsulePath(x0, y0, jx, jy, r0, r1)} ${capsulePath(jx, jy, ex, ey, r1, r2)}`;
  const a01 = Math.atan2(jy - y0, jx - x0);
  const a12 = Math.atan2(ey - jy, ex - jx);
  const n0x = -Math.sin(a01);
  const n0y = Math.cos(a01);
  const n1x = -Math.sin(a12);
  const n1y = Math.cos(a12);
  const hl = `M ${(x0 + n0x * (r0 * 0.42)).toFixed(1)} ${(y0 + n0y * (r0 * 0.42)).toFixed(1)}
    L ${(jx + n0x * (r1 * 0.42)).toFixed(1)} ${(jy + n0y * (r1 * 0.42)).toFixed(1)}
    M ${(jx + n1x * (r1 * 0.42)).toFixed(1)} ${(jy + n1y * (r1 * 0.42)).toFixed(1)}
    L ${(ex + n1x * (r2 * 0.42)).toFixed(1)} ${(ey + n1y * (r2 * 0.42)).toFixed(1)}`;
  return { d, hl };
}

function el<T extends Element>(id: string) {
  return document.getElementById(id) as T | null;
}

export function runGatekeeper(root: HTMLElement, options: GatekeeperOptions = {}): GatekeeperApi {
  let authVariant: GatekeeperAuthVariant = options.variant ?? "login";
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cleanups: Array<() => void> = [];
  const timers: number[] = [];
  const track = (fn: () => void) => cleanups.push(fn);
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.push(id);
    return id;
  };

  const canvas = el<HTMLCanvasElement>("universe-canvas");
  const ctx = canvas?.getContext("2d");
  let width = 0;
  let height = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const pointer = {
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.45,
    sx: window.innerWidth * 0.5,
    sy: window.innerHeight * 0.45,
    vx: 0,
    vy: 0,
    speed: 0,
  };
  const wakes: Array<{ x: number; y: number; r: number; maxR: number; alpha: number }> = [];
  const particles = Array.from({ length: 34 }, (_, i) => ({
    x: (i * 0.6180339887) % 1,
    y: ((i * 0.381966) + 0.13) % 1,
    r: 1.5 + (i % 4) * 1.1,
    depth: 0.35 + (i % 5) * 0.22,
    phase: i * 0.9,
  }));

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resizeCanvas);
  track(() => window.removeEventListener("resize", resizeCanvas));
  resizeCanvas();

  const gatekeeperStage = el<HTMLElement>("gatekeeper-stage");
  const rigSvg = el<SVGSVGElement>("rig-svg");
  const bodyGroup = el<SVGGElement>("character-body-group");
  const handleLever = el<SVGGElement>("handle-lever");
  const loadingRing = el<SVGSVGElement>("loading-ring");
  const setLoadingRing = (on: boolean) => {
    if (!loadingRing) return;
    loadingRing.style.display = on ? "block" : "none";
  };
  const authFormLayer = el<HTMLElement>("auth-form-layer");
  const welcomeBanner = el<HTMLElement>("welcome-banner");
  const welcomeGreeting = el<HTMLElement>("welcome-greeting");
  const skipWelcomeBtn = el<HTMLButtonElement>("skip-welcome-btn");

  const legLShape = el<SVGPathElement>("leg-left-shape");
  const legLHl = el<SVGPathElement>("leg-left-hl");
  const legRShape = el<SVGPathElement>("leg-right-shape");
  const legRHl = el<SVGPathElement>("leg-right-hl");
  const footL = el<SVGGElement>("foot-left");
  const footR = el<SVGGElement>("foot-right");
  const shadowL = el<SVGEllipseElement>("shadow-left");
  const shadowR = el<SVGEllipseElement>("shadow-right");
  const shadowGround = el<SVGEllipseElement>("shadow-ground");
  const armLShape = el<SVGPathElement>("arm-left-shape");
  const armLHl = el<SVGPathElement>("arm-left-hl");
  const handL = el<SVGGElement>("hand-left");
  const armRShape = el<SVGPathElement>("arm-right-shape");
  const armRHl = el<SVGPathElement>("arm-right-hl");
  const handR = el<SVGGElement>("hand-right");
  const eyeLeftGroup = el<SVGGElement>("eye-left-group");
  const eyeRightGroup = el<SVGGElement>("eye-right-group");
  const pupilLeftGroup = el<SVGGElement>("pupil-left-group");
  const pupilRightGroup = el<SVGGElement>("pupil-right-group");
  const upperLidL = el<SVGPathElement>("upper-lid-left");
  const lowerLidL = el<SVGPathElement>("lower-lid-left");
  const closedLidL = el<SVGPathElement>("closed-lid-left");
  const upperLidR = el<SVGPathElement>("upper-lid-right");
  const lowerLidR = el<SVGPathElement>("lower-lid-right");
  const closedLidR = el<SVGPathElement>("closed-lid-right");
  const browL = el<SVGPathElement>("brow-left");
  const browR = el<SVGPathElement>("brow-right");
  const mouthPath = el<SVGPathElement>("mouth-path");

  const emailInput = () => root.querySelector<HTMLInputElement>("#gk-email, #email");
  const passwordInput = () => root.querySelector<HTMLInputElement>("#gk-password, #password");
  const submitBtn = () => root.querySelector<HTMLButtonElement>("#gk-submit, #submit-btn");
  const togglePasswordBtn = () => root.querySelector<HTMLButtonElement>("#gk-toggle-password, #toggle-password");

  const rig: Rig = {
    lx: 156, ly: 416, rx: 604, ry: 416,
    handLRot: 0, handRRot: 0,
    lfx: 326, lfy: 684, rfx: 434, rfy: 684,
    bodyX: 0, bodyY: 0, bodyTilt: 0, bodyScaleX: 1, bodyScaleY: 1,
    eyeLx: 0, eyeLy: 0, eyeRx: 0, eyeRy: 0,
    blinkAmount: 0, squintAmount: 0, widenAmount: 0,
    browLOffset: 0, browROffset: 0,
    mode: "arrival_wave",
    idleMode: "breathe",
    isTypingLocked: false,
  };

  later(() => {
    if (rig.mode === "arrival_wave") rig.mode = "idle";
  }, 2200);

  if (!prefersReducedMotion) {
    const blinkTimer = window.setInterval(() => {
      if (rig.mode === "password" || rig.mode === "loading") return;
      const doubleBlink = Math.random() < 0.28;
      rig.blinkAmount = 1;
      later(() => {
        rig.blinkAmount = 0;
        if (doubleBlink) {
          later(() => {
            rig.blinkAmount = 1;
            later(() => { rig.blinkAmount = 0; }, 115);
          }, 110);
        }
      }, 125);
    }, 4100);
    track(() => clearInterval(blinkTimer));

        const idleCycle = ["breathe", "look", "cross", "stretch", "breathe", "look"];
        let idleIdx = 0;
        const idleTimer = window.setInterval(() => {
          if (rig.mode === "idle") {
            idleIdx = (idleIdx + 1) % idleCycle.length;
            rig.idleMode = idleCycle[idleIdx];
          }
        }, 4400);
    track(() => clearInterval(idleTimer));
  }

  const onPointerMove = (e: PointerEvent) => {
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    const spd = Math.hypot(dx, dy);
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (spd > 24 && wakes.length < 14 && !prefersReducedMotion) {
      wakes.push({ x: e.clientX, y: e.clientY, r: 10, maxR: 110 + Math.min(spd, 90), alpha: 0.34 });
    }
  };
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  track(() => window.removeEventListener("pointermove", onPointerMove));

  const bindFormListeners = () => {
    const email = emailInput();
    const password = passwordInput();
    const toggle = togglePasswordBtn();
    const submit = submitBtn();

    const onEmailFocus = () => {
      rig.isTypingLocked = true;
      if (rig.mode !== "loading") rig.mode = "email";
    };
    const onEmailBlur = () => {
      rig.isTypingLocked = false;
      if (rig.mode === "email") rig.mode = "idle";
    };
    const onPwFocus = () => {
      rig.isTypingLocked = true;
      rig.mode = password?.type === "text" ? "visible" : "password";
    };
    const onPwBlur = () => {
      rig.isTypingLocked = false;
      if (rig.mode === "password" || rig.mode === "visible") rig.mode = "idle";
    };
    const onToggle = () => {
      // React owns the input type; sync character mode after the click flips it.
      later(() => {
        const pw = passwordInput();
        if (!pw) return;
        const show = pw.type === "text";
        if (document.activeElement === pw || rig.mode === "password" || rig.mode === "visible") {
          rig.mode = show ? "visible" : "password";
        }
      }, 0);
    };
    const onEnter = () => {
      if (rig.mode === "idle" || rig.mode === "arrival_wave" || rig.mode === "email") {
        rig.mode = "hover";
        if (handleLever) handleLever.style.transform = "rotate(-16deg)";
      }
    };
    const onLeave = () => {
      if (rig.mode === "hover") {
        rig.mode = document.activeElement === email ? "email" : "idle";
        if (handleLever) handleLever.style.transform = "rotate(0deg)";
      }
    };

    email?.addEventListener("focus", onEmailFocus);
    email?.addEventListener("blur", onEmailBlur);
    password?.addEventListener("focus", onPwFocus);
    password?.addEventListener("blur", onPwBlur);
    toggle?.addEventListener("click", onToggle);
    submit?.addEventListener("pointerenter", onEnter);
    submit?.addEventListener("pointerleave", onLeave);

    track(() => {
      email?.removeEventListener("focus", onEmailFocus);
      email?.removeEventListener("blur", onEmailBlur);
      password?.removeEventListener("focus", onPwFocus);
      password?.removeEventListener("blur", onPwBlur);
      toggle?.removeEventListener("click", onToggle);
      submit?.removeEventListener("pointerenter", onEnter);
      submit?.removeEventListener("pointerleave", onLeave);
    });
  };
  // Forms mount after first paint — rebind shortly and on mutation
  later(bindFormListeners, 0);
  later(bindFormListeners, 50);

  let welcomeResolve: (() => void) | null = null;

  function finishDashboardTransition() {
    gatekeeperStage?.classList.add("camera-enter");
    welcomeBanner?.classList.add("is-fading");
    if (skipWelcomeBtn) skipWelcomeBtn.hidden = true;
    later(() => welcomeResolve?.(), 700);
  }

  const onSkip = () => finishDashboardTransition();
  skipWelcomeBtn?.addEventListener("click", onSkip);
  track(() => skipWelcomeBtn?.removeEventListener("click", onSkip));

  function clientToSvg(cx: number, cy: number) {
    const rect = rigSvg?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return { x: 380, y: 360 };
    return {
      x: ((cx - rect.left) / rect.width) * 760,
      y: ((cy - rect.top) / rect.height) * 720,
    };
  }

  let t = 0;
  let raf = 0;
  let alive = true;

  function animate() {
    if (!alive) return;
    if (!document.hidden && ctx && canvas) {
      if (!prefersReducedMotion) t += 0.016;

      pointer.vx = (pointer.vx + (pointer.x - pointer.sx) * 0.085) * 0.78;
      pointer.vy = (pointer.vy + (pointer.y - pointer.sy) * 0.085) * 0.78;
      pointer.sx += pointer.vx;
      pointer.sy += pointer.vy;
      pointer.speed = Math.hypot(pointer.vx, pointer.vy);

      const nx = Math.max(-1, Math.min(1, (pointer.sx / Math.max(width, 1)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (pointer.sy / Math.max(height, 1)) * 2 - 1));

      ctx.clearRect(0, 0, width, height);
      const bgGrad = ctx.createRadialGradient(
        width * 0.5 - nx * 40, height * 0.42 - ny * 30, 40,
        width * 0.5, height * 0.5, Math.max(width, height) * 0.88,
      );
      bgGrad.addColorStop(0, "#FFFFFF");
      bgGrad.addColorStop(0.38, "#F8F6FF");
      bgGrad.addColorStop(0.72, "#EAE4FC");
      bgGrad.addColorStop(1, "#D8CEF8");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const bloom1 = ctx.createRadialGradient(
        width * 0.24 + nx * 55, height * 0.28 + ny * 45, 10,
        width * 0.24 + nx * 55, height * 0.28 + ny * 45, width * 0.42,
      );
      bloom1.addColorStop(0, "rgba(112, 70, 232, 0.18)");
      bloom1.addColorStop(0.45, "rgba(234, 228, 252, 0.28)");
      bloom1.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = bloom1;
      ctx.fillRect(0, 0, width, height);

      const bloom2 = ctx.createRadialGradient(
        width * 0.78 - nx * 45, height * 0.72 - ny * 35, 10,
        width * 0.78 - nx * 45, height * 0.72 - ny * 35, width * 0.46,
      );
      bloom2.addColorStop(0, "rgba(91, 53, 201, 0.16)");
      bloom2.addColorStop(0.55, "rgba(234, 228, 252, 0.22)");
      bloom2.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = bloom2;
      ctx.fillRect(0, 0, width, height);

      // Soft lavender ground plane for a grounded stage feel.
      const ground = ctx.createRadialGradient(
        width * 0.5, height * 0.92, 20,
        width * 0.5, height * 0.88, width * 0.55,
      );
      ground.addColorStop(0, "rgba(91, 53, 201, 0.10)");
      ground.addColorStop(0.55, "rgba(234, 228, 252, 0.22)");
      ground.addColorStop(1, "rgba(248, 246, 255, 0)");
      ctx.fillStyle = ground;
      ctx.fillRect(0, height * 0.62, width, height * 0.38);

      const isPortalOpen = rig.mode === "welcome_pull" || rig.mode === "welcome_bow" || rig.mode === "welcome_enter";
      for (let layer = 0; layer < 3; layer++) {
        const parallax = (layer + 1) * 14;
        const yBase = height * (0.28 + layer * 0.24) + ny * parallax;
        ctx.beginPath();
        ctx.moveTo(-60, height + 60);
        for (let x = -60; x <= width + 60; x += 26) {
          const fold1 = Math.sin(x * 0.0038 + t * (0.35 + layer * 0.12) + layer * 1.4) * (36 - layer * 5);
          const fold2 = Math.cos(x * 0.0085 - t * 0.28 + layer) * 14;
          const dx = x - pointer.sx;
          const dy = (yBase + fold1 + fold2) - pointer.sy;
          const dist = Math.hypot(dx, dy);
          const bend = dist < 240 ? (1 - dist / 240) ** 2 * 44 * (dy >= 0 ? 1 : -1) : 0;
          const pullToPortal = isPortalOpen
            ? (height * 0.46 - (yBase + fold1)) * 0.24 * Math.exp(-Math.abs(x - width * 0.5) / 360)
            : 0;
          ctx.lineTo(x + nx * parallax * 0.4, yBase + fold1 + fold2 + bend + pullToPortal);
        }
        ctx.lineTo(width + 60, height + 60);
        ctx.closePath();
        const foldGrad = ctx.createLinearGradient(0, yBase - 80, 0, height);
        foldGrad.addColorStop(0, layer === 0 ? "rgba(234, 228, 252, 0.42)" : layer === 1 ? "rgba(112, 70, 232, 0.08)" : "rgba(91, 53, 201, 0.06)");
        foldGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = foldGrad;
        ctx.fill();
        ctx.strokeStyle = layer === 1 ? "rgba(112, 70, 232, 0.16)" : "rgba(255, 255, 255, 0.65)";
        ctx.lineWidth = layer === 1 ? 1.4 : 1.1;
        ctx.stroke();
      }

      const membranes = [
        { bx: 0.16, by: 0.34, rx: 145, ry: 95, rot: -0.35, depth: 24 },
        { bx: 0.84, by: 0.30, rx: 165, ry: 110, rot: 0.42, depth: 30 },
        { bx: 0.20, by: 0.78, rx: 130, ry: 82, rot: 0.25, depth: 36 },
        { bx: 0.82, by: 0.74, rx: 140, ry: 90, rot: -0.28, depth: 28 },
      ];
      membranes.forEach((m, idx) => {
        const mx = m.bx * width - nx * m.depth + Math.sin(t * 0.5 + idx) * 14;
        const my = m.by * height - ny * m.depth + Math.cos(t * 0.45 + idx) * 12;
        const d = Math.hypot(mx - pointer.sx, my - pointer.sy);
        const deform = d < 280 ? (1 - d / 280) * 0.16 : 0;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(m.rot + Math.sin(t * 0.25 + idx) * 0.06);
        ctx.scale(1 + deform, 1 - deform * 0.6);
        const mGrad = ctx.createRadialGradient(-m.rx * 0.25, -m.ry * 0.25, 8, 0, 0, m.rx);
        mGrad.addColorStop(0, "rgba(255, 255, 255, 0.72)");
        mGrad.addColorStop(0.55, "rgba(234, 228, 252, 0.36)");
        mGrad.addColorStop(1, "rgba(112, 70, 232, 0.08)");
        ctx.beginPath();
        ctx.ellipse(0, 0, m.rx, m.ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = mGrad;
        ctx.fill();
        ctx.strokeStyle = "rgba(112, 70, 232, 0.14)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(6, 4, m.rx * 0.68, m.ry * 0.68, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
        ctx.stroke();
        ctx.restore();
      });

      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        const yb = (height / 9) * (i + 1);
        for (let x = -40; x <= width + 40; x += 28) {
          const wave = Math.sin(x * 0.0052 + t * 0.45 + i * 0.75) * 18;
          const dx = x - pointer.sx;
          const dy = yb + wave - pointer.sy;
          const d = Math.hypot(dx, dy);
          const repel = d < 190 ? (1 - d / 190) ** 2 * 32 * (dy >= 0 ? 1 : -1) : 0;
          const y = yb + wave + repel;
          if (x === -40) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = i % 2 === 0 ? "rgba(112, 70, 232, 0.10)" : "rgba(234, 228, 252, 0.75)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      particles.forEach((p) => {
        const px = ((p.x * width + Math.sin(t * 0.3 + p.phase) * 18 - nx * p.depth * 34) + width) % width;
        const py = ((p.y * height + Math.cos(t * 0.25 + p.phase) * 14 - ny * p.depth * 26) + height) % height;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(112, 70, 232, ${(0.12 + p.depth * 0.16).toFixed(2)})`;
        ctx.fill();
      });

      for (let i = wakes.length - 1; i >= 0; i--) {
        const w = wakes[i];
        w.r += (w.maxR - w.r) * 0.09;
        w.alpha *= 0.93;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(112, 70, 232, ${w.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        if (w.alpha < 0.015) wakes.splice(i, 1);
      }

      if (bodyGroup && armLShape && armRShape && legLShape && legRShape) {
        const svgPtr = clientToSvg(pointer.sx, pointer.sy);
        let tLx = 152; let tLy = 414 + Math.sin(t * 1.8) * 5; let tHandLRot = 0;
        let tRx = 608; let tRy = 414 + Math.sin(t * 1.8 + 0.5) * 5; let tHandRRot = 0;
        let tLfx = 326; let tLfy = 684; let tRfx = 434; let tRfy = 684;
        // Keep body sway subtle so planted legs stay vertical under the hips.
        let tBx = rig.isTypingLocked ? 0 : nx * 3;
        let tBy = rig.isTypingLocked ? 0 : Math.sin(t * 1.9) * 2;
        let tBtilt = rig.isTypingLocked ? 0 : nx * 1.2;
        let tScaleX = 1; let tScaleY = 1;
        let tSquint = 0; let tWiden = 0; let tBrowL = 0; let tBrowR = 0;
        let mouthD = "M -16 42 Q 0 52 16 42";

        const distFace = Math.hypot(svgPtr.x - 380, svgPtr.y - 160);
        const distHandL = Math.hypot(svgPtr.x - rig.lx, svgPtr.y - rig.ly);
        const distHandR = Math.hypot(svgPtr.x - rig.rx, svgPtr.y - rig.ry);

        if (rig.mode === "arrival_wave") {
          tBx = 0; tBy = -4; tBtilt = 1.6;
          tLx = 104 + Math.sin(t * 8.5) * 20; tLy = 212 + Math.cos(t * 8.5) * 8;
          tHandLRot = 155 + Math.sin(t * 8.5) * 20;
          tWiden = 0.25; tBrowL = -5; tBrowR = -5;
          mouthD = "M -18 40 Q 0 56 18 40";
        } else if (rig.mode === "idle") {
          if (authVariant === "register") {
            // Curious lean when switching to signup — slightly wider eyes + tilt.
            tWiden = 0.22;
            tBrowL = -4 + Math.sin(t * 1.1) * 1.2;
            tBrowR = -3 + Math.cos(t * 1.05) * 1.1;
            tBtilt = 2.4 + nx * 1.4;
            tBy = -3 + Math.sin(t * 1.7) * 1.5;
            tLx = 168; tLy = 396; tRx = 592; tRy = 396;
            mouthD = "M -14 41 Q 0 54 14 41";
          } else if (distHandL < 95) {
            tLx = Math.max(85, Math.min(200, svgPtr.x + 12));
            tLy = Math.max(250, Math.min(440, svgPtr.y));
            tHandLRot = 40; tBrowL = -3;
          } else if (distHandR < 95) {
            tRx = Math.min(675, Math.max(560, svgPtr.x - 12));
            tRy = Math.max(250, Math.min(440, svgPtr.y));
            tHandRRot = -40; tBrowR = -3;
          } else if (distFace < 140) {
            tSquint = 0.28; tBrowL = -3; tBrowR = 2; tBtilt = nx * 3.8;
            mouthD = "M -13 43 Q 0 47 13 43";
          } else if (rig.idleMode === "cross") {
            tLx = 432; tLy = 376; tRx = 328; tRy = 376;
            tHandLRot = -70; tHandRRot = 70;
          } else if (rig.idleMode === "stretch") {
            tLx = 138; tLy = 230; tRx = 622; tRy = 230;
            tHandLRot = 160; tHandRRot = -160;
            tScaleY = 1.02; tScaleX = 0.985; tBy = -5;
          }
        } else if (rig.mode === "email") {
          tRx = 562; tRy = 382; tHandRRot = -25; tSquint = 0.18;
          mouthD = "M -12 44 Q 0 48 12 44";
        } else if (rig.mode === "password") {
          tLx = 326; tLy = 162; tHandLRot = 152;
          tRx = 434; tRy = 162; tHandRRot = -152;
          mouthD = "M -10 44 Q 0 44 10 44";
        } else if (rig.mode === "visible") {
          tLx = 175; tLy = 424; tRx = 585; tRy = 424;
          tBrowL = -3; tBrowR = -3;
          mouthD = "M -12 45 Q 0 43 12 45";
        } else if (rig.mode === "hover") {
          tRx = 516; tRy = 326; tHandRRot = -86;
          tWiden = 0.35; tBrowL = -5; tBrowR = -5; tBy = -4;
          mouthD = "M -14 42 Q 0 54 14 42";
        } else if (rig.mode === "loading") {
          tRx = 516; tRy = 326; tHandRRot = -86;
          tLx = 178; tLy = 418; tSquint = 0.12;
          mouthD = "M -11 44 Q 0 46 11 44";
        } else if (rig.mode === "error") {
          tRx = 472; tRy = 82 + Math.sin(t * 15) * 6; tHandRRot = -148 + Math.sin(t * 15) * 12;
          tBtilt = -4.8; tBrowL = 3; tBrowR = -8;
          mouthD = "M -13 46 Q -3 41 11 45";
        } else if (rig.mode === "welcome_reach") {
          tRx = 516; tRy = 326; tHandRRot = -86;
          tWiden = 0.3; tBrowL = -6; tBrowR = -6;
          mouthD = "M -18 40 Q 0 58 18 40";
        } else if (rig.mode === "welcome_pull") {
          tRx = 548; tRy = 334; tHandRRot = -76;
          tBx = -34; tBtilt = -3.5; tLfx = 296;
          mouthD = "M -18 40 Q 0 58 18 40";
        } else if (rig.mode === "welcome_bow" || rig.mode === "welcome_enter") {
          tBx = -188; tBy = 14; tBtilt = 6.5;
          tLfx = 146; tRfx = 248;
          tRx = 392; tRy = 310; tHandRRot = -48;
          tLx = -46 + Math.sin(t * 7.5) * 16; tLy = 224; tHandLRot = 152 + Math.sin(t * 7.5) * 18;
          tWiden = 0.25; tBrowL = -6; tBrowR = -6;
          mouthD = "M -20 39 Q 0 60 20 39";
        }

        const ease = prefersReducedMotion ? 1 : 0.14;
        rig.lx += (tLx - rig.lx) * ease; rig.ly += (tLy - rig.ly) * ease;
        rig.rx += (tRx - rig.rx) * ease; rig.ry += (tRy - rig.ry) * ease;
        rig.handLRot += (tHandLRot - rig.handLRot) * ease;
        rig.handRRot += (tHandRRot - rig.handRRot) * ease;
        rig.lfx += (tLfx - rig.lfx) * ease; rig.lfy += (tLfy - rig.lfy) * ease;
        rig.rfx += (tRfx - rig.rfx) * ease; rig.rfy += (tRfy - rig.rfy) * ease;
        rig.bodyX += (tBx - rig.bodyX) * 0.12;
        rig.bodyY += (tBy - rig.bodyY) * 0.12;
        rig.bodyTilt += (tBtilt - rig.bodyTilt) * 0.12;
        rig.bodyScaleX += (tScaleX - rig.bodyScaleX) * 0.12;
        rig.bodyScaleY += (tScaleY - rig.bodyScaleY) * 0.12;
        rig.squintAmount += (tSquint - rig.squintAmount) * 0.16;
        rig.widenAmount += (tWiden - rig.widenAmount) * 0.16;
        rig.browLOffset += (tBrowL - rig.browLOffset) * 0.16;
        rig.browROffset += (tBrowR - rig.browROffset) * 0.16;

        bodyGroup.setAttribute(
          "transform",
          `translate(${rig.bodyX.toFixed(1)}, ${rig.bodyY.toFixed(1)}) rotate(${rig.bodyTilt.toFixed(2)}, 380, 440) scale(${rig.bodyScaleX.toFixed(3)}, ${rig.bodyScaleY.toFixed(3)})`,
        );

        const rad = (rig.bodyTilt * Math.PI) / 180;
        const cosT = Math.cos(rad);
        const sinT = Math.sin(rad);
        const toWorld = (px: number, py: number) => {
          const dx = (px - 380) * rig.bodyScaleX;
          const dy = (py - 440) * rig.bodyScaleY;
          return {
            x: 380 + rig.bodyX + dx * cosT - dy * sinT,
            y: 440 + rig.bodyY + dx * sinT + dy * cosT,
          };
        };
        const shL = toWorld(212, 266);
        const shR = toWorld(548, 266);
        const hipL = toWorld(326, 536);
        const hipR = toWorld(434, 536);

        const ikArmL = solveIK(shL.x, shL.y, rig.lx, rig.ly, 92, 86, false);
        const armLGeo = buildTaperedLimb(shL.x, shL.y, ikArmL.jx, ikArmL.jy, ikArmL.ex, ikArmL.ey, 16.5, 12.5, 9.5);
        armLShape.setAttribute("d", armLGeo.d);
        armLHl?.setAttribute("d", armLGeo.hl);
        handL?.setAttribute("transform", `translate(${ikArmL.ex.toFixed(1)}, ${ikArmL.ey.toFixed(1)}) rotate(${rig.handLRot.toFixed(1)})`);

        const ikArmR = solveIK(shR.x, shR.y, rig.rx, rig.ry, 92, 86, true);
        const armRGeo = buildTaperedLimb(shR.x, shR.y, ikArmR.jx, ikArmR.jy, ikArmR.ex, ikArmR.ey, 16.5, 12.5, 9.5);
        armRShape.setAttribute("d", armRGeo.d);
        armRHl?.setAttribute("d", armRGeo.hl);
        handR?.setAttribute("transform", `translate(${ikArmR.ex.toFixed(1)}, ${ikArmR.ey.toFixed(1)}) rotate(${rig.handRRot.toFixed(1)})`);

        // Plant feet under hips (except welcome step-aside) so legs stay straight columns.
        const steppingAside =
          rig.mode === "welcome_pull" || rig.mode === "welcome_bow" || rig.mode === "welcome_enter";
        const footLX = steppingAside ? rig.lfx : hipL.x;
        const footLY = rig.lfy;
        const footRX = steppingAside ? rig.rfx : hipR.x;
        const footRY = rig.rfy;

        const ikLegL = solveStraightLimb(hipL.x, hipL.y, footLX, footLY, 75, 73);
        const legLGeo = buildTaperedLimb(hipL.x, hipL.y, ikLegL.jx, ikLegL.jy, ikLegL.ex, ikLegL.ey, 18.5, 14, 11);
        legLShape.setAttribute("d", legLGeo.d);
        legLHl?.setAttribute("d", legLGeo.hl);
        footL?.setAttribute("transform", `translate(${ikLegL.ex.toFixed(1)}, ${ikLegL.ey.toFixed(1)})`);
        shadowL?.setAttribute("cx", ikLegL.ex.toFixed(1));

        const ikLegR = solveStraightLimb(hipR.x, hipR.y, footRX, footRY, 75, 73);
        const legRGeo = buildTaperedLimb(hipR.x, hipR.y, ikLegR.jx, ikLegR.jy, ikLegR.ex, ikLegR.ey, 18.5, 14, 11);
        legRShape.setAttribute("d", legRGeo.d);
        legRHl?.setAttribute("d", legRGeo.hl);
        footR?.setAttribute("transform", `translate(${ikLegR.ex.toFixed(1)}, ${ikLegR.ey.toFixed(1)})`);
        shadowR?.setAttribute("cx", ikLegR.ex.toFixed(1));

        const midFootX = (ikLegL.ex + ikLegR.ex) * 0.5;
        shadowGround?.setAttribute("cx", midFootX.toFixed(1));
        shadowGround?.setAttribute(
          "rx",
          Math.max(96, Math.abs(ikLegR.ex - ikLegL.ex) * 0.72 + 48).toFixed(1),
        );

        const eyeLRect = eyeLeftGroup?.getBoundingClientRect();
        const eyeRRect = eyeRightGroup?.getBoundingClientRect();
        const elCx = (eyeLRect?.left ?? 0) + (eyeLRect?.width ?? 0) * 0.5;
        const elCy = (eyeLRect?.top ?? 0) + (eyeLRect?.height ?? 0) * 0.5;
        const erCx = (eyeRRect?.left ?? 0) + (eyeRRect?.width ?? 0) * 0.5;
        const erCy = (eyeRRect?.top ?? 0) + (eyeRRect?.height ?? 0) * 0.5;

        let tEyeLx = Math.max(-15, Math.min(15, (pointer.sx - elCx) * 0.045));
        let tEyeLy = Math.max(-10, Math.min(10, (pointer.sy - elCy) * 0.045));
        let tEyeRx = Math.max(-15, Math.min(15, (pointer.sx - erCx) * 0.045));
        let tEyeRy = Math.max(-10, Math.min(10, (pointer.sy - erCy) * 0.045));

        if (rig.mode === "email") {
          tEyeLx = 1; tEyeLy = 10; tEyeRx = -1; tEyeRy = 10;
        } else if (rig.mode === "visible") {
          tEyeLx = -15; tEyeLy = -4; tEyeRx = -15; tEyeRy = -4;
        } else if (rig.mode === "hover" || rig.mode === "loading") {
          tEyeLx = 4; tEyeLy = 9; tEyeRx = 6; tEyeRy = 9;
        } else if (rig.mode === "error") {
          tEyeLx = 9; tEyeLy = -7; tEyeRx = 9; tEyeRy = -7;
        } else if (rig.mode === "idle" && rig.idleMode === "look") {
          tEyeLx = Math.sin(t * 1.3) * 11; tEyeLy = Math.cos(t * 0.9) * 4;
          tEyeRx = Math.sin(t * 1.3) * 11; tEyeRy = Math.cos(t * 0.9) * 4;
        }

        rig.eyeLx += (tEyeLx - rig.eyeLx) * 0.18;
        rig.eyeLy += (tEyeLy - rig.eyeLy) * 0.18;
        rig.eyeRx += (tEyeRx - rig.eyeRx) * 0.18;
        rig.eyeRy += (tEyeRy - rig.eyeRy) * 0.18;
        pupilLeftGroup?.setAttribute("transform", `translate(${rig.eyeLx.toFixed(1)}, ${rig.eyeLy.toFixed(1)})`);
        pupilRightGroup?.setAttribute("transform", `translate(${rig.eyeRx.toFixed(1)}, ${rig.eyeRy.toFixed(1)})`);

        const closed = rig.mode === "password" ? 1 : rig.blinkAmount;
        const upY = -28 + closed * 30 + rig.squintAmount * 14 - rig.widenAmount * 5;
        const loY = 28 - closed * 26 - rig.squintAmount * 14 + rig.widenAmount * 4;
        const upD = `M -42 -36 L 42 -36 L 42 ${upY.toFixed(1)} Q 0 ${(upY + 4).toFixed(1)} -42 ${upY.toFixed(1)} Z`;
        const loD = `M -42 36 L 42 36 L 42 ${loY.toFixed(1)} Q 0 ${(loY - 4).toFixed(1)} -42 ${loY.toFixed(1)} Z`;
        upperLidL?.setAttribute("d", upD);
        lowerLidL?.setAttribute("d", loD);
        upperLidR?.setAttribute("d", upD);
        lowerLidR?.setAttribute("d", loD);
        closedLidL?.setAttribute("opacity", closed > 0.7 ? "1" : "0");
        closedLidR?.setAttribute("opacity", closed > 0.7 ? "1" : "0");
        browL?.setAttribute("transform", `translate(0, ${rig.browLOffset.toFixed(1)})`);
        browR?.setAttribute("transform", `translate(0, ${rig.browROffset.toFixed(1)})`);
        mouthPath?.setAttribute("d", mouthD);
      }
    }
    raf = requestAnimationFrame(animate);
  }
  raf = requestAnimationFrame(animate);
  track(() => cancelAnimationFrame(raf));

  const api: GatekeeperApi = {
    setMode: (mode) => { rig.mode = mode; },
    setAuthVariant: (variant) => { authVariant = variant; },
    showLoading: () => {
      rig.isTypingLocked = false;
      rig.mode = "loading";
      setLoadingRing(true);
      if (handleLever) handleLever.style.transform = "rotate(-18deg)";
      const btn = submitBtn();
      if (btn) btn.disabled = true;
    },
    showError: () => {
      setLoadingRing(false);
      const btn = submitBtn();
      if (btn) btn.disabled = false;
      if (handleLever) handleLever.style.transform = "rotate(0deg)";
      rig.mode = "error";
      later(() => { if (rig.mode === "error") rig.mode = "idle"; }, 2400);
    },
    playWelcome: (firstName: string) => new Promise((resolve) => {
      welcomeResolve = resolve;
      setLoadingRing(false);
      const btn = submitBtn();
      if (btn) btn.disabled = false;

      if (prefersReducedMotion) {
        finishDashboardTransition();
        return;
      }

      if (welcomeGreeting) welcomeGreeting.textContent = `Тавтай морил, ${firstName}!`;
      if (skipWelcomeBtn) skipWelcomeBtn.hidden = false;
      authFormLayer?.classList.add("is-faded");
      rig.mode = "welcome_reach";
      if (handleLever) handleLever.style.transform = "rotate(-26deg)";

      later(() => { rig.mode = "welcome_pull"; }, 360);
      later(() => {
        rig.mode = "welcome_bow";
        if (welcomeBanner) {
          welcomeBanner.hidden = false;
          welcomeBanner.classList.remove("is-fading");
        }
      }, 920);
      later(() => {
        rig.mode = "welcome_enter";
        finishDashboardTransition();
      }, 2100);
    }),
    resetIdle: () => {
      setLoadingRing(false);
      const btn = submitBtn();
      if (btn) btn.disabled = false;
      if (handleLever) handleLever.style.transform = "rotate(0deg)";
      authFormLayer?.classList.remove("is-faded");
      gatekeeperStage?.classList.remove("camera-enter");
      if (welcomeBanner) {
        welcomeBanner.hidden = true;
        welcomeBanner.classList.add("is-fading");
      }
      if (skipWelcomeBtn) skipWelcomeBtn.hidden = true;
      rig.mode = "idle";
    },
    destroy: () => {
      alive = false;
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      cleanups.forEach((fn) => fn());
    },
  };

  return api;
}

export function extractFirstName(email: string) {
  const raw = (email || "").split("@")[0].split(/[._-]/)[0] || "Хэрэглэгч";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
