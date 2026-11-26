import {
  Vec2,
  clamp,
  easeInOut,
  easeOutCubic,
  highlightPath,
  lerp,
  lerpVec,
  limbPath,
  solveTwoBone,
} from "./math";

export type RigMode =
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

export type IdleCycle = "breathe" | "look" | "stretch" | "cross" | "tap" | "shift";

type Pose = {
  leftHand: Vec2;
  rightHand: Vec2;
  leftFoot: Vec2;
  rightFoot: Vec2;
  gaze: Vec2;
  lidUpper: number;
  lidLower: number;
  brow: number;
  mouth: number;
  bodyNudge: Vec2;
  handlePull: number;
  closedLids: number;
};

const SHOULDER_L: Vec2 = { x: 248, y: 250 };
const SHOULDER_R: Vec2 = { x: 512, y: 250 };
const HIP_L: Vec2 = { x: 326, y: 520 };
const HIP_R: Vec2 = { x: 434, y: 520 };
const ARM_UPPER = 92;
const ARM_LOWER = 88;
const LEG_UPPER = 86;
const LEG_LOWER = 84;

const IDLE_CYCLE: IdleCycle[] = ["breathe", "look", "stretch", "cross", "tap", "shift"];

function basePose(): Pose {
  return {
    leftHand: { x: 152, y: 412 },
    rightHand: { x: 608, y: 412 },
    leftFoot: { x: 326, y: 684 },
    rightFoot: { x: 434, y: 684 },
    gaze: { x: 0, y: 0 },
    lidUpper: 0,
    lidLower: 0,
    brow: 0,
    mouth: 0.35,
    bodyNudge: { x: 0, y: 0 },
    handlePull: 0,
    closedLids: 0,
  };
}

function modePose(mode: RigMode, idle: IdleCycle, phase: number): Pose {
  const p = basePose();
  const s = Math.sin(phase);
  const c = Math.cos(phase * 0.85);

  // Shared breathing on body (kept small — form stays visually locked).
  p.bodyNudge = { x: c * 1.2, y: s * 2.4 };

  switch (mode) {
    case "arrival_wave": {
      const wave = easeOutCubic(clamp(phase / 2.2, 0, 1));
      p.rightHand = { x: 560 + Math.sin(phase * 10) * 18, y: 150 - wave * 20 };
      p.leftHand = { x: 170, y: 430 };
      p.mouth = 0.7;
      p.gaze = { x: 6, y: -4 };
      break;
    }
    case "idle": {
      p.leftHand = { x: 152 + c * 3, y: 412 + s * 4 };
      p.rightHand = { x: 608 - c * 3, y: 412 + s * 4 };
      if (idle === "look") {
        p.gaze = { x: Math.sin(phase * 0.7) * 10, y: Math.cos(phase * 0.5) * 4 };
      } else if (idle === "stretch") {
        p.leftHand = { x: 120, y: 200 + s * 8 };
        p.rightHand = { x: 640, y: 200 - s * 8 };
        p.bodyNudge.y -= 4;
      } else if (idle === "cross") {
        p.leftHand = { x: 340, y: 360 };
        p.rightHand = { x: 420, y: 360 };
      } else if (idle === "tap") {
        p.rightHand = { x: 540, y: 480 + Math.abs(Math.sin(phase * 6)) * 10 };
      } else if (idle === "shift") {
        p.leftFoot = { x: 318 + s * 6, y: 684 };
        p.rightFoot = { x: 442 - s * 4, y: 684 };
        p.bodyNudge.x = s * 3;
      } else {
        // breathe — already applied
        p.gaze = { x: s * 2, y: c * 1.5 };
      }
      break;
    }
    case "email": {
      p.rightHand = { x: 455, y: 175 };
      p.leftHand = { x: 168, y: 420 };
      p.gaze = { x: 8, y: 6 };
      p.lidUpper = 0.22;
      p.lidLower = 0.08;
      p.brow = -0.15;
      break;
    }
    case "password": {
      p.leftHand = { x: 330, y: 155 };
      p.rightHand = { x: 430, y: 155 };
      p.closedLids = 1;
      p.lidUpper = 1;
      p.lidLower = 0.4;
      p.brow = 0.35;
      p.mouth = 0.15;
      break;
    }
    case "visible": {
      p.leftHand = { x: 160, y: 430 };
      p.rightHand = { x: 600, y: 430 };
      p.gaze = { x: 14, y: -2 };
      p.lidUpper = 0.05;
      break;
    }
    case "hover": {
      p.rightHand = { x: 520, y: 326 };
      p.leftHand = { x: 170, y: 410 };
      p.gaze = { x: 12, y: 4 };
      p.lidUpper = -0.08;
      p.lidLower = -0.05;
      p.mouth = 0.55;
      p.handlePull = 0.15;
      break;
    }
    case "loading": {
      p.rightHand = { x: 524, y: 326 };
      p.leftHand = { x: 180, y: 400 };
      p.handlePull = 0.85;
      p.gaze = { x: 10, y: 2 };
      p.lidUpper = 0.12;
      p.mouth = 0.25;
      break;
    }
    case "error": {
      p.rightHand = { x: 500, y: 130 + Math.abs(Math.sin(phase * 5)) * 8 };
      p.leftHand = { x: 180, y: 420 };
      p.brow = 0.85;
      p.gaze = { x: -4, y: -6 };
      p.mouth = 0.05;
      p.handlePull = 0;
      break;
    }
    case "welcome_reach": {
      p.rightHand = { x: 524, y: 326 };
      p.leftHand = { x: 200, y: 380 };
      p.handlePull = 0.4;
      p.mouth = 0.75;
      p.gaze = { x: 8, y: 0 };
      break;
    }
    case "welcome_pull": {
      p.rightHand = { x: 510, y: 326 };
      p.leftHand = { x: 220, y: 370 };
      p.handlePull = 1;
      p.bodyNudge = { x: -6, y: 2 };
      p.mouth = 0.8;
      break;
    }
    case "welcome_bow": {
      p.rightHand = { x: 500, y: 360 };
      p.leftHand = { x: 260, y: 360 };
      p.bodyNudge = { x: 0, y: 18 };
      p.gaze = { x: 0, y: 10 };
      p.lidUpper = 0.2;
      p.mouth = 0.65;
      p.handlePull = 0.6;
      break;
    }
    case "welcome_enter": {
      p.rightHand = { x: 524, y: 326 };
      p.leftHand = { x: 236, y: 380 };
      p.bodyNudge = { x: 0, y: -8 };
      p.handlePull = 1;
      p.mouth = 0.85;
      break;
    }
  }
  return p;
}

function el<T extends SVGElement>(root: SVGSVGElement, id: string) {
  return root.getElementById(id) as T | null;
}

export type RigHandle = {
  setMode: (mode: RigMode) => void;
  getMode: () => RigMode;
  destroy: () => void;
};

export function startRig(
  svg: SVGSVGElement,
  opts: {
    reducedMotion?: boolean;
    onWelcomeComplete?: () => void;
  } = {},
): RigHandle {
  const reduced = !!opts.reducedMotion;
  let mode: RigMode = "arrival_wave";
  let idle: IdleCycle = "breathe";
  let modeStarted = performance.now();
  let idleStarted = performance.now();
  let current = basePose();
  let raf = 0;
  let running = true;
  let blinkT = 0;
  let welcomeNotified = false;

  const armLeftShape = el<SVGPathElement>(svg, "arm-left-shape");
  const armRightShape = el<SVGPathElement>(svg, "arm-right-shape");
  const armLeftHl = el<SVGPathElement>(svg, "arm-left-hl");
  const armRightHl = el<SVGPathElement>(svg, "arm-right-hl");
  const legLeftShape = el<SVGPathElement>(svg, "leg-left-shape");
  const legRightShape = el<SVGPathElement>(svg, "leg-right-shape");
  const legLeftHl = el<SVGPathElement>(svg, "leg-left-hl");
  const legRightHl = el<SVGPathElement>(svg, "leg-right-hl");
  const handLeft = el<SVGGElement>(svg, "hand-left");
  const handRight = el<SVGGElement>(svg, "hand-right");
  const footLeft = el<SVGGElement>(svg, "foot-left");
  const footRight = el<SVGGElement>(svg, "foot-right");
  const shadowLeft = el<SVGEllipseElement>(svg, "shadow-left");
  const shadowRight = el<SVGEllipseElement>(svg, "shadow-right");
  const bodyGroup = el<SVGGElement>(svg, "character-body-group");
  const handleLever = el<SVGGElement>(svg, "handle-lever");
  const pupilL = el<SVGGElement>(svg, "pupil-left-group");
  const pupilR = el<SVGGElement>(svg, "pupil-right-group");
  const upperLidL = el<SVGPathElement>(svg, "upper-lid-left");
  const upperLidR = el<SVGPathElement>(svg, "upper-lid-right");
  const lowerLidL = el<SVGPathElement>(svg, "lower-lid-left");
  const lowerLidR = el<SVGPathElement>(svg, "lower-lid-right");
  const closedL = el<SVGPathElement>(svg, "closed-lid-left");
  const closedR = el<SVGPathElement>(svg, "closed-lid-right");
  const browL = el<SVGPathElement>(svg, "brow-left");
  const browR = el<SVGPathElement>(svg, "brow-right");
  const mouth = el<SVGPathElement>(svg, "mouth-path");
  const scleraL = el<SVGEllipseElement>(svg, "sclera-left");
  const scleraR = el<SVGEllipseElement>(svg, "sclera-right");

  function setMode(next: RigMode) {
    if (mode === next) return;
    mode = next;
    modeStarted = performance.now();
    if (next.startsWith("welcome")) welcomeNotified = false;
  }

  function applyLimb(
    shape: SVGPathElement | null,
    hl: SVGPathElement | null,
    root: Vec2,
    hand: Vec2,
    upper: number,
    lower: number,
    bend: number,
    widths: [number, number, number],
  ) {
    const { mid, end } = solveTwoBone(root, hand, upper, lower, bend);
    if (shape) shape.setAttribute("d", limbPath(root, mid, end, widths[0], widths[1], widths[2]));
    if (hl) hl.setAttribute("d", highlightPath(root, mid, end));
    return end;
  }

  function frame(now: number) {
    if (!running) return;
    const modeAge = (now - modeStarted) / 1000;
    const phase = reduced ? 0 : now / 1000;

    // Mode transitions / idle cycling
    if (mode === "arrival_wave" && modeAge >= 2.2) {
      mode = "idle";
      modeStarted = now;
      idleStarted = now;
    }
    if (mode === "idle" && !reduced && now - idleStarted > 3200) {
      idle = IDLE_CYCLE[(IDLE_CYCLE.indexOf(idle) + 1) % IDLE_CYCLE.length];
      idleStarted = now;
    }
    if (mode === "welcome_reach" && modeAge >= 0.45) setMode("welcome_pull");
    else if (mode === "welcome_pull" && modeAge >= 0.45) setMode("welcome_bow");
    else if (mode === "welcome_bow" && modeAge >= 0.5) setMode("welcome_enter");
    else if (mode === "welcome_enter" && modeAge >= 0.55 && !welcomeNotified) {
      welcomeNotified = true;
      opts.onWelcomeComplete?.();
    }

    if (mode === "error" && modeAge >= 1.6) {
      mode = "idle";
      modeStarted = now;
    }

    const target = modePose(mode, idle, phase);
    const blend = reduced ? 1 : 1 - Math.exp(-0.14);
    current = {
      leftHand: lerpVec(current.leftHand, target.leftHand, blend),
      rightHand: lerpVec(current.rightHand, target.rightHand, blend),
      leftFoot: lerpVec(current.leftFoot, target.leftFoot, blend),
      rightFoot: lerpVec(current.rightFoot, target.rightFoot, blend),
      gaze: lerpVec(current.gaze, target.gaze, blend),
      lidUpper: lerp(current.lidUpper, target.lidUpper, blend),
      lidLower: lerp(current.lidLower, target.lidLower, blend),
      brow: lerp(current.brow, target.brow, blend),
      mouth: lerp(current.mouth, target.mouth, blend),
      bodyNudge: lerpVec(current.bodyNudge, target.bodyNudge, blend),
      handlePull: lerp(current.handlePull, target.handlePull, blend),
      closedLids: lerp(current.closedLids, target.closedLids, blend),
    };

    // Soft blink (not during password cover)
    if (!reduced && mode !== "password") {
      blinkT += 0.016;
      if (blinkT > 3.8) {
        const b = easeInOut(clamp((blinkT - 3.8) / 0.12, 0, 1));
        const close = b < 0.5 ? b * 2 : (1 - b) * 2;
        current.lidUpper = Math.max(current.lidUpper, close);
        if (blinkT > 4.05) blinkT = 0;
      }
    }

    const bodyOrigin: Vec2 = {
      x: SHOULDER_L.x + current.bodyNudge.x,
      y: SHOULDER_L.y + current.bodyNudge.y,
    };
    const bodyOriginR: Vec2 = {
      x: SHOULDER_R.x + current.bodyNudge.x,
      y: SHOULDER_R.y + current.bodyNudge.y,
    };
    const hipL = { x: HIP_L.x + current.bodyNudge.x * 0.4, y: HIP_L.y + current.bodyNudge.y * 0.2 };
    const hipR = { x: HIP_R.x + current.bodyNudge.x * 0.4, y: HIP_R.y + current.bodyNudge.y * 0.2 };

    const leftEnd = applyLimb(
      armLeftShape,
      armLeftHl,
      bodyOrigin,
      current.leftHand,
      ARM_UPPER,
      ARM_LOWER,
      1,
      [22, 16, 12],
    );
    const rightEnd = applyLimb(
      armRightShape,
      armRightHl,
      bodyOriginR,
      current.rightHand,
      ARM_UPPER,
      ARM_LOWER,
      -1,
      [22, 16, 12],
    );
    applyLimb(legLeftShape, legLeftHl, hipL, current.leftFoot, LEG_UPPER, LEG_LOWER, -1, [24, 18, 14]);
    applyLimb(legRightShape, legRightHl, hipR, current.rightFoot, LEG_UPPER, LEG_LOWER, 1, [24, 18, 14]);

    handLeft?.setAttribute("transform", `translate(${leftEnd.x}, ${leftEnd.y})`);
    handRight?.setAttribute("transform", `translate(${rightEnd.x}, ${rightEnd.y})`);
    footLeft?.setAttribute("transform", `translate(${current.leftFoot.x}, ${current.leftFoot.y})`);
    footRight?.setAttribute("transform", `translate(${current.rightFoot.x}, ${current.rightFoot.y})`);
    shadowLeft?.setAttribute("cx", String(current.leftFoot.x));
    shadowRight?.setAttribute("cx", String(current.rightFoot.x));

    // isTypingLocked: body translation stays tiny so the auth form doesn't drift.
    if (bodyGroup) {
      bodyGroup.style.transform = `translate(${current.bodyNudge.x.toFixed(2)}px, ${current.bodyNudge.y.toFixed(2)}px)`;
    }

    if (handleLever) {
      const angle = -72 * current.handlePull;
      handleLever.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }

    pupilL?.setAttribute("transform", `translate(${current.gaze.x}, ${current.gaze.y})`);
    pupilR?.setAttribute("transform", `translate(${current.gaze.x}, ${current.gaze.y})`);

    const uy = -28 + current.lidUpper * 30;
    const ly = 28 - current.lidLower * 18;
    const upperPath = `M -42 -34 L 42 -34 L 42 ${uy.toFixed(1)} Q 0 ${(uy + 4).toFixed(1)} -42 ${uy.toFixed(1)} Z`;
    const lowerPath = `M -42 34 L 42 34 L 42 ${ly.toFixed(1)} Q 0 ${(ly - 4).toFixed(1)} -42 ${ly.toFixed(1)} Z`;
    upperLidL?.setAttribute("d", upperPath);
    upperLidR?.setAttribute("d", upperPath);
    lowerLidL?.setAttribute("d", lowerPath);
    lowerLidR?.setAttribute("d", lowerPath);

    const closedOpacity = String(current.closedLids);
    closedL?.setAttribute("opacity", closedOpacity);
    closedR?.setAttribute("opacity", closedOpacity);
    if (scleraL) scleraL.style.opacity = String(1 - current.closedLids * 0.85);
    if (scleraR) scleraR.style.opacity = String(1 - current.closedLids * 0.85);

    const browLift = current.brow * 10;
    browL?.setAttribute("d", `M -86 ${(-42 - browLift).toFixed(1)} Q -56 ${(-54 - browLift * 1.4).toFixed(1)} -28 ${(-44 - browLift * 0.6).toFixed(1)}`);
    browR?.setAttribute("d", `M 28 ${(-44 - browLift * 0.6).toFixed(1)} Q 56 ${(-54 - browLift * 1.4).toFixed(1)} 86 ${(-42 - browLift).toFixed(1)}`);

    const smile = current.mouth;
    const my = 42 + (1 - smile) * 6;
    const dip = 42 + smile * 14;
    mouth?.setAttribute("d", `M -16 ${my.toFixed(1)} Q 0 ${dip.toFixed(1)} 16 ${my.toFixed(1)}`);

    raf = requestAnimationFrame(frame);
  }

  raf = requestAnimationFrame(frame);

  return {
    setMode,
    getMode: () => mode,
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
}
