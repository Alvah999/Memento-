import type { DogMood } from "./types";

type Props = {
  mood: DogMood;
  lookX?: number;
  lookY?: number;
  progress?: number;
  showFolderCheck?: boolean;
  companion?: boolean;
  collar?: boolean;
};

/** Stitch ring: r=86, circumference ≈ 540.35 */
const RING = 2 * Math.PI * 86;

const ALERT_MOODS: DogMood[] = ["hungry", "excited", "aiming", "catching", "disappointed"];
const HAPPY_CLOSED: DogMood[] = ["chewing", "success"];
const SLEEP_MOODS: DogMood[] = ["sleeping", "satisfied"];

export function DogCharacter({ mood, lookX = 0, lookY = 0, progress = 0, showFolderCheck = false, companion = false, collar = false }: Props) {
  const pupilX = Math.max(-2.2, Math.min(2.2, lookX * 2.2));
  const pupilY = Math.max(-1.8, Math.min(1.8, lookY * 1.8));
  const offset = RING - (Math.max(0, Math.min(100, progress)) / 100) * RING;
  const showRing = !companion && (mood === "chewing" || mood === "success");
  const alertFace = ALERT_MOODS.includes(mood);
  const happyClosed = HAPPY_CLOSED.includes(mood);
  const sleepFace = SLEEP_MOODS.includes(mood);
  const catchPose = mood === "catching";
  const settlePose = mood === "satisfied" || mood === "sleeping";

  return (
    <g className={`gr-dog mood-${mood}`} transform="translate(260, 236)">
      {/* Thin purple progress ring — Stitch state 6 */}
      <g className="gr-progress" opacity={showRing ? 1 : 0}>
        <circle r="86" fill="none" stroke="#EFECF7" strokeWidth="3.5" />
        <circle
          className="gr-progress-ring"
          r="86"
          fill="none"
          stroke="#7046E8"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={RING}
          strokeDashoffset={offset}
          transform="rotate(-90)"
        />
      </g>

      <ellipse
        className="gr-dog-shadow"
        cx="0"
        cy={settlePose ? 58 : catchPose ? 80 : 64}
        rx={settlePose ? 76 : 56}
        ry={settlePose ? 12 : 9}
        fill="#EAE4FC"
      />

      <g
        className="gr-dog-figure"
        transform={
          catchPose
            ? "translate(0, -12) rotate(-6)"
            : settlePose
              ? "translate(0, 8)"
              : undefined
        }
      >
        {/* Tail — Stitch path language */}
        <g className="gr-dog-tail">
          <path
            d={settlePose ? "M 42 26 Q 74 22 72 6" : "M 38 22 Q 74 -4 68 -24"}
            fill="none"
            stroke="#E59A32"
            strokeWidth="12"
            strokeLinecap="round"
          />
        </g>

        {/* Body */}
        <g className="gr-dog-body">
          <rect
            x={settlePose ? -48 : -42}
            y="-6"
            width={settlePose ? 98 : 84}
            height={settlePose ? 64 : 68}
            rx="34"
            fill="#F5B951"
          />
          <ellipse cx="-6" cy="30" rx={settlePose ? 24 : 22} ry={settlePose ? 24 : 26} fill="#FFF3D6" />
          {!settlePose ? (
            <>
              <ellipse cx="-22" cy="60" rx="12" ry="8" fill="#F9CA72" />
              <ellipse cx="12" cy="60" rx="12" ry="8" fill="#F9CA72" />
            </>
          ) : null}
          <path
            d={settlePose ? "M -34 2 Q -2 12 30 2" : "M -32 2 Q -2 12 28 2"}
            fill="none"
            stroke="#7046E8"
            strokeWidth="8"
            strokeLinecap="round"
          />
        </g>

        {/* Head */}
        {collar && <path d="M -33 14 Q -7 29 20 17" fill="none" stroke="#4285D9" strokeWidth="7" strokeLinecap="round" />}
        <g className="gr-dog-head" transform={`translate(${settlePose ? -8 : -6}, ${settlePose ? -28 : -34})`}>
          <g className="gr-dog-ear left">
            <path
              d={
                settlePose
                  ? "M -38 -12 Q -54 -2 -48 24 Q -42 34 -32 24 Z"
                  : "M -38 -14 Q -58 -10 -50 18 Q -42 26 -32 18 Z"
              }
              fill="#D98A2B"
            />
          </g>
          <g className="gr-dog-ear right">
            <path
              d={
                settlePose
                  ? "M 38 -12 Q 54 -2 48 24 Q 42 34 32 24 Z"
                  : "M 38 -14 Q 58 -10 50 18 Q 42 26 32 18 Z"
              }
              fill="#D98A2B"
            />
          </g>

          <rect x="-40" y="-32" width="80" height="68" rx="34" fill="#F7C363" />
          <ellipse cx="0" cy="12" rx="22" ry="16" fill="#FFF3D6" />
          <ellipse className="gr-dog-nose" cx="0" cy="4" rx="8" ry="5.5" fill="#17152C" />

          {/* Alert eyes — hungry / aiming / catching */}
          <g className="gr-face-alert" opacity={alertFace ? 1 : 0} style={{ pointerEvents: "none" }}>
            <circle cx="-15" cy="-8" r="6.5" fill="#FFFFFF" className="gr-eye-white" />
            <circle cx="15" cy="-8" r="6.5" fill="#FFFFFF" className="gr-eye-white" />
            <circle className="gr-pupil" cx={-16 + pupilX} cy={-8 + pupilY} r="4" fill="#17152C" />
            <circle className="gr-pupil" cx={14 + pupilX} cy={-8 + pupilY} r="4" fill="#17152C" />
            <path className="gr-mouth-open" d="M -12 14 Q 0 28 12 14 Z" fill="#17152C" opacity={mood === "catching" ? 1 : 0.85} />
            <path
              className="gr-mouth-smile"
              d="M -8 16 Q 0 20 8 16"
              fill="none"
              stroke="#17152C"
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity={mood === "catching" ? 0 : 1}
            />
          </g>

          {/* Happy closed eyes — chewing / success (Stitch 6–7) */}
          <g className="gr-face-happy" opacity={happyClosed ? 1 : 0} style={{ pointerEvents: "none" }}>
            <path d="M -20 -8 Q -14 -13 -8 -8" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M 8 -8 Q 14 -13 20 -8" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            {mood === "chewing" ? (
              <path d="M -7 16 Q 0 21 7 16" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            ) : (
              <>
                <path d="M -10 14 Q 0 25 10 14 Z" fill="#17152C" />
                <ellipse cx="0" cy="20" rx="5" ry="4" fill="#FB7185" />
              </>
            )}
          </g>

          {/* Satisfied / sleeping face — Stitch state 8 */}
          <g className="gr-face-sleep gr-dog-sleep-eyes" opacity={sleepFace ? 1 : 0} style={{ pointerEvents: "none" }}>
            <path d="M -22 -6 Q -15 0 -8 -6" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M 8 -6 Q 15 0 22 -6" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M -8 15 Q 0 22 8 15" fill="none" stroke="#17152C" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="-24" cy="6" r="4.5" fill="#FB7185" opacity="0.45" />
            <circle cx="24" cy="6" r="4.5" fill="#FB7185" opacity="0.45" />
          </g>
        </g>
      </g>

      {/* Materials folder + check — Stitch state 7 */}
      <g className={`gr-folder-check${showFolderCheck ? " is-on" : ""}`} transform="translate(108, -8)">
        <rect x="-32" y="-24" width="64" height="48" rx="12" fill="#EAE4FC" stroke="#7046E8" strokeWidth="2" />
        <path d="M -18 -10 H -4 L 0 -5 H 18 V 12 H -18 Z" fill="#7046E8" />
        <circle cx="22" cy="-16" r="12" fill="#15803D" />
        <path
          d="M 16 -16 L 20 -12 L 28 -20"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </g>
  );
}
