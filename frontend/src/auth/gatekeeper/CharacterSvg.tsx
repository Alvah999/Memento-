/** Gatekeeper character SVG rig (viewBox 760×720). */

export function CharacterSvg() {
  return (
    <svg id="rig-svg" viewBox="0 0 760 720" className="gk-rig" aria-hidden="true">
      <defs>
        <radialGradient id="body-satin" cx="38%" cy="22%" r="78%" fx="34%" fy="18%">
          <stop offset="0%" stopColor="#8C6AF0" />
          <stop offset="28%" stopColor="#7046E8" />
          <stop offset="68%" stopColor="#5B35C9" />
          <stop offset="100%" stopColor="#3E1F99" />
        </radialGradient>
        <linearGradient id="body-rim-sheen" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
          <stop offset="35%" stopColor="#EAE4FC" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#17152C" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id="limb-satin-l" x1="0%" y1="0%" x2="100%" y2="80%">
          <stop offset="0%" stopColor="#845FF0" />
          <stop offset="55%" stopColor="#683FE0" />
          <stop offset="100%" stopColor="#4826AB" />
        </linearGradient>
        <linearGradient id="limb-satin-r" x1="100%" y1="0%" x2="0%" y2="80%">
          <stop offset="0%" stopColor="#845FF0" />
          <stop offset="55%" stopColor="#683FE0" />
          <stop offset="100%" stopColor="#4826AB" />
        </linearGradient>
        <radialGradient id="foot-satin" cx="42%" cy="28%" r="70%">
          <stop offset="0%" stopColor="#8A63F2" />
          <stop offset="55%" stopColor="#5B35C9" />
          <stop offset="100%" stopColor="#3C1E94" />
        </radialGradient>
        <radialGradient id="sclera-grad" cx="45%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="82%" stopColor="#F8F6FF" />
          <stop offset="100%" stopColor="#E1D8FA" />
        </radialGradient>
        <clipPath id="clip-eye-l">
          <ellipse cx="0" cy="0" rx="37" ry="28" />
        </clipPath>
        <clipPath id="clip-eye-r">
          <ellipse cx="0" cy="0" rx="37" ry="28" />
        </clipPath>
        <filter id="soft-shadow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id="ground-shadow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
      </defs>

      <ellipse id="shadow-ground" cx="380" cy="698" rx="118" ry="16" fill="#5B35C9" fillOpacity="0.18" filter="url(#ground-shadow)" />
      <ellipse id="shadow-left" cx="326" cy="692" rx="42" ry="10" fill="#5B35C9" fillOpacity="0.28" filter="url(#soft-shadow)" />
      <ellipse id="shadow-right" cx="434" cy="692" rx="42" ry="10" fill="#5B35C9" fillOpacity="0.28" filter="url(#soft-shadow)" />

      <g id="legs-layer">
        <g id="leg-left">
          <path id="leg-left-shape" d="" fill="url(#limb-satin-l)" />
          <path id="leg-left-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.30" strokeWidth="3.8" strokeLinecap="round" />
          <g id="foot-left" transform="translate(326, 684)">
            <ellipse cx="2" cy="6" rx="24" ry="8" fill="#3E1F99" fillOpacity="0.22" />
            <path d="M -24 5 C -26 -10 8 -16 28 3 C 30 10 -20 12 -24 5 Z" fill="url(#foot-satin)" />
            <path d="M -16 1 C -14 -8 10 -10 20 1" fill="none" stroke="#FFFFFF" strokeOpacity="0.38" strokeWidth="2.4" strokeLinecap="round" />
          </g>
        </g>
        <g id="leg-right">
          <path id="leg-right-shape" d="" fill="url(#limb-satin-r)" />
          <path id="leg-right-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.30" strokeWidth="3.8" strokeLinecap="round" />
          <g id="foot-right" transform="translate(434, 684)">
            <ellipse cx="-2" cy="6" rx="24" ry="8" fill="#3E1F99" fillOpacity="0.22" />
            <path d="M -28 3 C -10 -16 26 -10 24 5 C 20 12 -26 11 -28 3 Z" fill="url(#foot-satin)" />
            <path d="M -20 1 C -8 -10 14 -8 16 1" fill="none" stroke="#FFFFFF" strokeOpacity="0.38" strokeWidth="2.4" strokeLinecap="round" />
          </g>
        </g>
      </g>

      <g id="character-body-group" style={{ transformOrigin: "380px 440px" }}>
        <path
          id="character-silhouette"
          d="M 380 48 C 476 48, 542 104, 554 198 C 566 292, 560 402, 536 476 C 518 532, 466 552, 380 552 C 294 552, 242 532, 224 476 C 200 402, 194 292, 206 198 C 218 104, 284 48, 380 48 Z"
          fill="url(#body-satin)"
        />
        <path
          d="M 380 55 C 470 55, 534 109, 546 200 C 557 290, 551 398, 529 470 C 512 524, 462 544, 380 544 C 298 544, 248 524, 231 470 C 209 398, 203 290, 214 200 C 226 109, 290 55, 380 55 Z"
          fill="none"
          stroke="url(#body-rim-sheen)"
          strokeWidth="2"
        />
        <ellipse cx="338" cy="92" rx="118" ry="34" fill="#FFFFFF" fillOpacity="0.14" />
        <ellipse cx="420" cy="210" rx="70" ry="120" fill="#FFFFFF" fillOpacity="0.05" />
        <ellipse cx="300" cy="340" rx="48" ry="90" fill="#3E1F99" fillOpacity="0.10" />

        <g id="door-handle-group" transform="translate(524, 326)">
          <rect x="-4" y="-18" width="14" height="38" rx="7" fill="#EAE4FC" />
          <rect x="-2" y="-16" width="5" height="34" rx="2.5" fill="#FFFFFF" fillOpacity="0.78" />
          <g id="handle-lever" style={{ transformOrigin: "3px 0px", transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" }}>
            <circle cx="3" cy="0" r="6.5" fill="#FFFFFF" />
            <circle cx="1" cy="-1.5" r="2.2" fill="#EAE4FC" fillOpacity="0.85" />
            <path d="M 3 0 L -18 0" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
          </g>
        </g>

        <text x="380" y="98" textAnchor="middle" fill="#FFFFFF" fillOpacity="0.92" fontSize="11" fontWeight="600" letterSpacing="2.4">
          MEMENTO VIVERE
        </text>

        <g id="face-group" transform="translate(380, 160)">
          <path id="brow-left" d="M -86 -42 Q -56 -54 -28 -44" fill="none" stroke="#EAE4FC" strokeWidth="4.5" strokeLinecap="round" opacity="0.92" />
          <path id="brow-right" d="M 28 -44 Q 56 -54 86 -42" fill="none" stroke="#EAE4FC" strokeWidth="4.5" strokeLinecap="round" opacity="0.92" />

          <g id="eye-left-group" transform="translate(-56, 0)">
            <ellipse cx="0" cy="3" rx="40" ry="30" fill="#3E1F99" fillOpacity="0.45" />
            <ellipse id="sclera-left" cx="0" cy="0" rx="37" ry="28" fill="url(#sclera-grad)" />
            <g clipPath="url(#clip-eye-l)">
              <g id="pupil-left-group">
                <circle cx="0" cy="0" r="13.5" fill="#17152C" />
                <circle cx="4.5" cy="-4.5" r="4" fill="#FFFFFF" fillOpacity="0.96" />
                <circle cx="-4.2" cy="4.8" r="1.8" fill="#FFFFFF" fillOpacity="0.65" />
              </g>
              <path id="upper-lid-left" d="M -42 -34 L 42 -34 L 42 -28 Q 0 -24 -42 -28 Z" fill="#5B35C9" />
              <path id="lower-lid-left" d="M -42 34 L 42 34 L 42 28 Q 0 24 -42 28 Z" fill="#5B35C9" />
            </g>
            <path id="closed-lid-left" d="M -35 2 Q 0 11 35 2" fill="none" stroke="#EAE4FC" strokeWidth="3" strokeLinecap="round" opacity="0" />
          </g>

          <g id="eye-right-group" transform="translate(56, 0)">
            <ellipse cx="0" cy="3" rx="40" ry="30" fill="#3E1F99" fillOpacity="0.45" />
            <ellipse id="sclera-right" cx="0" cy="0" rx="37" ry="28" fill="url(#sclera-grad)" />
            <g clipPath="url(#clip-eye-r)">
              <g id="pupil-right-group">
                <circle cx="0" cy="0" r="13.5" fill="#17152C" />
                <circle cx="4.5" cy="-4.5" r="4" fill="#FFFFFF" fillOpacity="0.96" />
                <circle cx="-4.2" cy="4.8" r="1.8" fill="#FFFFFF" fillOpacity="0.65" />
              </g>
              <path id="upper-lid-right" d="M -42 -34 L 42 -34 L 42 -28 Q 0 -24 -42 -28 Z" fill="#5B35C9" />
              <path id="lower-lid-right" d="M -42 34 L 42 34 L 42 28 Q 0 24 -42 28 Z" fill="#5B35C9" />
            </g>
            <path id="closed-lid-right" d="M -35 2 Q 0 11 35 2" fill="none" stroke="#EAE4FC" strokeWidth="3" strokeLinecap="round" opacity="0" />
          </g>

          <path id="mouth-path" d="M -16 42 Q 0 52 16 42" fill="none" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" opacity="0.95" />
        </g>
      </g>

      <g id="arms-layer">
        <g id="arm-left">
          <path id="arm-left-shape" d="" fill="url(#limb-satin-l)" />
          <path id="arm-left-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="3" strokeLinecap="round" />
          <g id="hand-left" transform="translate(152, 412)">
            <ellipse cx="0" cy="0" rx="15" ry="14" fill="#7046E8" />
            <ellipse cx="-2" cy="-3" rx="10" ry="8" fill="#8C6AF0" fillOpacity="0.62" />
            <ellipse cx="3" cy="2" rx="5" ry="4" fill="#5B35C9" fillOpacity="0.28" />
            <path d="M -11 -4 C -20 1 -21 12 -14 14" fill="none" stroke="#5B35C9" strokeWidth="5.4" strokeLinecap="round" />
            <path d="M -7 8 C -9 22 -6 28 -2 27" fill="none" stroke="#683FE0" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M -1 10 C -1 24 1 29 4 28" fill="none" stroke="#683FE0" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M 5 9 C 6 22 8 26 11 25" fill="none" stroke="#683FE0" strokeWidth="4.8" strokeLinecap="round" />
            <path d="M 10 5 C 14 16 16 20 17 18" fill="none" stroke="#5B35C9" strokeWidth="4.4" strokeLinecap="round" />
          </g>
        </g>
        <g id="arm-right">
          <path id="arm-right-shape" d="" fill="url(#limb-satin-r)" />
          <path id="arm-right-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.30" strokeWidth="3.2" strokeLinecap="round" />
          <g id="hand-right" transform="translate(608, 412)">
            <ellipse cx="0" cy="0" rx="15" ry="14" fill="#7046E8" />
            <ellipse cx="2" cy="-3" rx="10" ry="8" fill="#8C6AF0" fillOpacity="0.62" />
            <ellipse cx="-3" cy="2" rx="5" ry="4" fill="#5B35C9" fillOpacity="0.28" />
            <path d="M 11 -4 C 20 1 21 12 14 14" fill="none" stroke="#5B35C9" strokeWidth="5.4" strokeLinecap="round" />
            <path d="M 7 8 C 9 22 6 28 2 27" fill="none" stroke="#683FE0" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M 1 10 C 1 24 -1 29 -4 28" fill="none" stroke="#683FE0" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M -5 9 C -6 22 -8 26 -11 25" fill="none" stroke="#683FE0" strokeWidth="4.8" strokeLinecap="round" />
            <path d="M -10 5 C -14 16 -16 20 -17 18" fill="none" stroke="#5B35C9" strokeWidth="4.4" strokeLinecap="round" />
          </g>
        </g>
      </g>
    </svg>
  );
}
