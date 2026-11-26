export type Vec2 = { x: number; y: number };

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function lerpVec(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export function dist(a: Vec2, b: Vec2) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

export function norm(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

export function rot(v: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** Two-bone IK. `bendSign` chooses elbow/knee side (+1 / -1). */
export function solveTwoBone(
  root: Vec2,
  target: Vec2,
  upper: number,
  lower: number,
  bendSign: number,
): { mid: Vec2; end: Vec2 } {
  const to = sub(target, root);
  const reach = clamp(Math.hypot(to.x, to.y), 0.001, upper + lower - 0.5);
  const dir = scale(to, 1 / Math.hypot(to.x, to.y));
  const cosA = clamp((upper * upper + reach * reach - lower * lower) / (2 * upper * reach), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA)) * Math.sign(bendSign || 1);
  const midDir = {
    x: dir.x * cosA - dir.y * sinA,
    y: dir.x * sinA + dir.y * cosA,
  };
  const mid = add(root, scale(midDir, upper));
  const end = add(root, scale(dir, reach));
  return { mid, end };
}

/** Soft tapered limb path through three joints. */
export function limbPath(a: Vec2, b: Vec2, c: Vec2, widthA: number, widthB: number, widthC: number) {
  const n1 = norm(rot(sub(b, a), Math.PI / 2));
  const n2 = norm(rot(sub(c, b), Math.PI / 2));
  const nMid = norm({ x: n1.x + n2.x, y: n1.y + n2.y });
  const p = (p0: Vec2, n: Vec2, w: number) => ({
    l: add(p0, scale(n, w)),
    r: add(p0, scale(n, -w)),
  });
  const A = p(a, n1, widthA);
  const B = p(b, nMid, widthB);
  const C = p(c, n2, widthC);
  return [
    `M ${A.l.x.toFixed(1)} ${A.l.y.toFixed(1)}`,
    `Q ${B.l.x.toFixed(1)} ${B.l.y.toFixed(1)} ${C.l.x.toFixed(1)} ${C.l.y.toFixed(1)}`,
    `L ${C.r.x.toFixed(1)} ${C.r.y.toFixed(1)}`,
    `Q ${B.r.x.toFixed(1)} ${B.r.y.toFixed(1)} ${A.r.x.toFixed(1)} ${A.r.y.toFixed(1)}`,
    "Z",
  ].join(" ");
}

export function highlightPath(a: Vec2, b: Vec2, c: Vec2, offset = 6) {
  const n1 = norm(rot(sub(b, a), Math.PI / 2));
  const n2 = norm(rot(sub(c, b), Math.PI / 2));
  const p1 = add(a, scale(n1, offset));
  const p2 = add(b, scale(norm({ x: n1.x + n2.x, y: n1.y + n2.y }), offset));
  const p3 = add(c, scale(n2, offset * 0.7));
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
}

export function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

export function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
