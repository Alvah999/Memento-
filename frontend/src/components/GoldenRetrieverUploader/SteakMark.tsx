type Props = {
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  dragging?: boolean;
};

/** Stitch steak token from Retriever States (catch mid-air). */
export function SteakMark({ x, y, scale = 1, rotation = 0, opacity = 1, dragging = false }: Props) {
  return (
    <g
      className={`gr-steak${dragging ? " is-dragging" : ""}`}
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${rotation.toFixed(1)}) scale(${scale.toFixed(3)})`}
      opacity={opacity}
      style={{ pointerEvents: "none" }}
    >
      <path
        d="M -32 -10 C -36 -26 -8 -32 16 -22 C 38 -14 40 12 24 22 C 6 32 -26 24 -32 -10 Z"
        fill="#E11D48"
      />
      <path
        d="M -24 -7 C -26 -19 -6 -24 12 -16 C 28 -10 30 9 18 16 C 4 24 -19 18 -24 -7 Z"
        fill="#FB7185"
      />
      <circle cx="-10" cy="-2" r="7" fill="#FFF3D6" />
    </g>
  );
}

export function steakScaleForSize(bytes: number) {
  const mb = bytes / (1024 * 1024);
  // Stitch catch uses ~0.68 base; size maps within a tight visual range.
  return Math.max(0.58, Math.min(1.05, 0.68 + mb * 0.02));
}
