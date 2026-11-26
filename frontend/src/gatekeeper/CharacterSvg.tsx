/** Static SVG rig — paths for limbs are filled each frame by `startRig`. */
export function CharacterSvg() {
  return (
    <svg
      id="rig-svg"
      viewBox="0 0 760 720"
      className="gk-rig"
      aria-hidden="true"
    >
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
          <stop offset="0%" stopColor="#7E57EB" />
          <stop offset="65%" stopColor="#5B35C9" />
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
        <filter id="soft-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>

      <ellipse id="shadow-left" cx="326" cy="690" rx="38" ry="9" fill="#5B35C9" fillOpacity="0.22" filter="url(#soft-shadow)" />
      <ellipse id="shadow-right" cx="434" cy="690" rx="38" ry="9" fill="#5B35C9" fillOpacity="0.22" filter="url(#soft-shadow)" />

      <g id="legs-layer">
        <g id="leg-left">
          <path id="leg-left-shape" d="" fill="url(#limb-satin-l)" />
          <path id="leg-left-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.26" strokeWidth="3.5" strokeLinecap="round" />
          <g id="foot-left" transform="translate(326, 684)">
            <path d="M -22 4 C -24 -12 10 -15 26 2 C 29 9 -18 11 -22 4 Z" fill="url(#foot-satin)" />
            <path d="M -15 1 C -14 -7 8 -9 19 1" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </g>
        <g id="leg-right">
          <path id="leg-right-shape" d="" fill="url(#limb-satin-r)" />
          <path id="leg-right-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.26" strokeWidth="3.5" strokeLinecap="round" />
          <g id="foot-right" transform="translate(434, 684)">
            <path d="M -26 2 C -10 -15 24 -12 22 4 C 18 11 -29 9 -26 2 Z" fill="url(#foot-satin)" />
            <path d="M -19 1 C -8 -9 14 -7 15 1" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </g>
      </g>

      <g id="character-body-group" style={{ transformOrigin: "380px 440px" }}>
        <path
          id="character-silhouette"
          d="M 380 48
             C 476 48, 542 104, 554 198
             C 566 292, 560 402, 536 476
             C 518 532, 466 552, 380 552
             C 294 552, 242 532, 224 476
             C 200 402, 194 292, 206 198
             C 218 104, 284 48, 380 48 Z"
          fill="url(#body-satin)"
        />
        <path
          d="M 380 55
             C 470 55, 534 109, 546 200
             C 557 290, 551 398, 529 470
             C 512 524, 462 544, 380 544
             C 298 544, 248 524, 231 470
             C 209 398, 203 290, 214 200
             C 226 109, 290 55, 380 55 Z"
          fill="none"
          stroke="url(#body-rim-sheen)"
          strokeWidth="2"
        />
        <ellipse cx="348" cy="96" rx="108" ry="30" fill="#FFFFFF" fillOpacity="0.09" />

        <g id="door-handle-group" transform="translate(524, 326)">
          <rect x="-4" y="-18" width="14" height="38" rx="7" fill="#EAE4FC" />
          <rect x="-2" y="-16" width="5" height="34" rx="2.5" fill="#FFFFFF" fillOpacity="0.7" />
          <g id="handle-lever" style={{ transformOrigin: "3px 0px" }}>
            <circle cx="3" cy="0" r="6" fill="#FFFFFF" />
            <path d="M 3 0 L -18 0" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
          </g>
        </g>

        <text
          x="380"
          y="98"
          textAnchor="middle"
          fill="#FFFFFF"
          fillOpacity="0.88"
          fontSize="11"
          fontWeight="600"
          letterSpacing="3.2"
        >
          MEMENTOS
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
            <ellipse cx="0" cy="0" rx="14" ry="13" fill="#9B7BF5" />
            <ellipse cx="-2" cy="-2" rx="9" ry="7" fill="#EAE4FC" fillOpacity="0.55" />
            <path d="M -10 -3 C -19 2 -20 11 -14 13" fill="none" stroke="#D3BBFF" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M -7 8 C -9 21 -6 26 -3 26" fill="none" stroke="#C7AAFF" strokeWidth="5" strokeLinecap="round" />
            <path d="M -1 9 C -1 23 1 28 4 27" fill="none" stroke="#C7AAFF" strokeWidth="5" strokeLinecap="round" />
            <path d="M 5 8 C 6 21 8 25 10 24" fill="none" stroke="#C7AAFF" strokeWidth="4.6" strokeLinecap="round" />
            <path d="M 10 5 C 13 15 15 19 16 17" fill="none" stroke="#D3BBFF" strokeWidth="4.2" strokeLinecap="round" />
          </g>
        </g>
        <g id="arm-right">
          <path id="arm-right-shape" d="" fill="url(#limb-satin-r)" />
          <path id="arm-right-hl" d="" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="3" strokeLinecap="round" />
          <g id="hand-right" transform="translate(608, 412)">
            <ellipse cx="0" cy="0" rx="14" ry="13" fill="#9B7BF5" />
            <ellipse cx="2" cy="-2" rx="9" ry="7" fill="#EAE4FC" fillOpacity="0.55" />
            <path d="M 10 -3 C 19 2 20 11 14 13" fill="none" stroke="#D3BBFF" strokeWidth="5.2" strokeLinecap="round" />
            <path d="M 7 8 C 9 21 6 26 3 26" fill="none" stroke="#C7AAFF" strokeWidth="5" strokeLinecap="round" />
            <path d="M 1 9 C 1 23 -1 28 -4 27" fill="none" stroke="#C7AAFF" strokeWidth="5" strokeLinecap="round" />
            <path d="M -5 8 C -6 21 -8 25 -10 24" fill="none" stroke="#C7AAFF" strokeWidth="4.6" strokeLinecap="round" />
            <path d="M -10 5 C -13 15 -15 19 -16 17" fill="none" stroke="#D3BBFF" strokeWidth="4.2" strokeLinecap="round" />
          </g>
        </g>
      </g>
    </svg>
  );
}
