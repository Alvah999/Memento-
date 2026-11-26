import { ReactNode, useEffect, useRef, useState } from "react";
import { CharacterSvg } from "./CharacterSvg";
import { RigHandle, RigMode, startRig } from "./rig";
import { startUniverseCanvas, UniverseHandle } from "./universeCanvas";
import "./styles.css";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type InteractionMode = Extract<RigMode, "idle" | "email" | "password" | "visible" | "hover">;

export type GatekeeperApi = {
  setInteractionMode: (mode: InteractionMode) => void;
  beginLoading: () => void;
  endLoading: (next?: InteractionMode) => void;
  showError: (message: string) => void;
  clearError: () => void;
  runWelcome: (firstName: string) => Promise<void>;
  passwordVisible: boolean;
  setPasswordVisible: (v: boolean) => void;
  reducedMotion: boolean;
  loading: boolean;
  error: string;
};

export type GatekeeperShellProps = {
  title: string;
  variant?: "login" | "register";
  children: (api: GatekeeperApi) => ReactNode;
  /** Secondary chrome under the stage (demo chips, nav links) — kept off the character body. */
  aux?: ReactNode | ((api: GatekeeperApi) => ReactNode);
};

/**
 * Full Gatekeeper stage: universe canvas + portal + living character + form slot.
 * Auth forms render via `children` so login/register keep real Memento wiring.
 */
export function GatekeeperShell({ title, variant = "login", children, aux }: GatekeeperShellProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const universeRef = useRef<UniverseHandle | null>(null);
  const rigRef = useRef<RigHandle | null>(null);
  const welcomeResolveRef = useRef<(() => void) | null>(null);
  const interactionLocked = useRef(false);

  const [reducedMotion] = useState(() => prefersReducedMotion());
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [welcomeName, setWelcomeName] = useState("");
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [skipVisible, setSkipVisible] = useState(false);
  const [formHidden, setFormHidden] = useState(false);
  const [cameraEnter, setCameraEnter] = useState(false);
  const errorUnlockTimer = useRef<number | null>(null);

  function clearErrorUnlockTimer() {
    if (errorUnlockTimer.current != null) {
      window.clearTimeout(errorUnlockTimer.current);
      errorUnlockTimer.current = null;
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = svgHostRef.current;
    if (!canvas || !host) return;
    const svg = host.querySelector("#rig-svg") as SVGSVGElement | null;
    if (!svg) return;

    universeRef.current = startUniverseCanvas(canvas, { reducedMotion });
    rigRef.current = startRig(svg, {
      reducedMotion,
      onWelcomeComplete: () => {
        setCameraEnter(true);
        window.setTimeout(() => welcomeResolveRef.current?.(), reducedMotion ? 280 : 900);
      },
    });

    return () => {
      clearErrorUnlockTimer();
      universeRef.current?.destroy();
      rigRef.current?.destroy();
      universeRef.current = null;
      rigRef.current = null;
    };
  }, [reducedMotion]);

  function canInteract() {
    if (interactionLocked.current || loading) return false;
    const mode = rigRef.current?.getMode();
    if (mode === "error" || mode?.startsWith("welcome") || mode === "loading" || mode === "arrival_wave") {
      return false;
    }
    return true;
  }

  function setInteractionMode(mode: InteractionMode) {
    if (!canInteract()) return;
    if (mode === "password" && passwordVisible) {
      rigRef.current?.setMode("visible");
      return;
    }
    rigRef.current?.setMode(mode);
  }

  function beginLoading() {
    clearErrorUnlockTimer();
    setLoading(true);
    setError("");
    interactionLocked.current = true;
    rigRef.current?.setMode("loading");
  }

  function endLoading(next: InteractionMode = "idle") {
    clearErrorUnlockTimer();
    setLoading(false);
    interactionLocked.current = false;
    rigRef.current?.setMode(next);
  }

  function showError(message: string) {
    clearErrorUnlockTimer();
    setLoading(false);
    setError(message);
    // Keep locked through error choreography so submit blur/mouseleave cannot snap to idle.
    interactionLocked.current = true;
    rigRef.current?.setMode("error");
    errorUnlockTimer.current = window.setTimeout(() => {
      interactionLocked.current = false;
      errorUnlockTimer.current = null;
      if (rigRef.current?.getMode() === "error") {
        rigRef.current.setMode("idle");
      }
    }, reducedMotion ? 400 : 1700);
  }

  function clearError() {
    setError("");
  }

  function finishWelcomeNow() {
    setCameraEnter(true);
    welcomeResolveRef.current?.();
  }

  function runWelcome(firstName: string) {
    return new Promise<void>((resolve) => {
      setLoading(false);
      setFormHidden(true);
      setWelcomeName(firstName || "");
      setWelcomeVisible(true);
      setSkipVisible(true);
      interactionLocked.current = true;

      welcomeResolveRef.current = () => {
        welcomeResolveRef.current = null;
        resolve();
      };

      if (reducedMotion) {
        window.setTimeout(() => {
          setCameraEnter(true);
          window.setTimeout(() => welcomeResolveRef.current?.(), 250);
        }, 200);
        return;
      }
      rigRef.current?.setMode("welcome_reach");
    });
  }

  useEffect(() => {
    if (!passwordVisible) return;
    const mode = rigRef.current?.getMode();
    if (mode === "password") rigRef.current?.setMode("visible");
  }, [passwordVisible]);

  const api: GatekeeperApi = {
    setInteractionMode,
    beginLoading,
    endLoading,
    showError,
    clearError,
    runWelcome,
    passwordVisible,
    setPasswordVisible,
    reducedMotion,
    loading,
    error,
  };

  return (
    <div className="gk-root">
      <canvas ref={canvasRef} className="gk-canvas" aria-hidden="true" />

      <button
        type="button"
        className={`gk-skip${skipVisible ? " is-visible" : ""}`}
        onClick={finishWelcomeNow}
      >
        Алгасах →
      </button>

      <div className={`gk-welcome${welcomeVisible ? " is-visible" : ""}`} aria-live="polite">
        <h2 className="gk-editorial">
          {welcomeName ? `Тавтай морил, ${welcomeName}!` : "Тавтай морил!"}
        </h2>
      </div>

      <main
        className={`gk-stage${cameraEnter ? " camera-enter" : ""}${welcomeVisible ? " is-welcoming" : ""}${variant === "register" ? " is-register-stage" : ""}`}
      >
        <div className="gk-portal" aria-hidden="true">
          <div className="gk-portal-halo" />
          <div className="gk-portal-passage">
            <div className="gk-portal-core">
              <div className="gk-portal-core-mid">
                <div className="gk-portal-core-dot" />
              </div>
            </div>
          </div>
          <svg
            className={`gk-loading-ring${loading ? " is-visible is-spinning" : ""}`}
            viewBox="0 0 404 550"
          >
            <rect
              x="6"
              y="6"
              width="392"
              height="538"
              rx="196"
              fill="none"
              stroke="#7046E8"
              strokeWidth="3"
              strokeDasharray="140 860"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div ref={svgHostRef} className="gk-rig-host" style={{ position: "absolute", inset: 0 }}>
          <CharacterSvg />
        </div>

        {variant !== "register" ? (
          <div className={`gk-form-layer${formHidden ? " is-hidden" : ""}`}>
            <h1>{title}</h1>
            {children(api)}
          </div>
        ) : null}
      </main>

      {variant === "register" ? (
        <div className={`gk-form-layer is-register${formHidden ? " is-hidden" : ""}`}>
          <h1>{title}</h1>
          {children(api)}
        </div>
      ) : null}

      {aux && !welcomeVisible ? (
        <div className="gk-aux">{typeof aux === "function" ? aux(api) : aux}</div>
      ) : null}
    </div>
  );
}

/** Shared password visibility toggle wired to cover-eyes / visible modes. */
export function PasswordField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  passwordVisible: boolean;
  setPasswordVisible: (v: boolean) => void;
  onFocusMode: () => void;
  onBlurMode: () => void;
  autoComplete?: string;
  name?: string;
  minLength?: number;
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={props.id}>{props.label}</label>
      <div className="gk-password-wrap">
        <input
          id={props.id}
          name={props.name}
          type={props.passwordVisible ? "text" : "password"}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          onFocus={props.onFocusMode}
          onBlur={props.onBlurMode}
          autoComplete={props.autoComplete}
          minLength={props.minLength}
          required={props.required}
          disabled={props.disabled}
          placeholder="••••••••"
        />
        <button
          type="button"
          className="gk-eye-btn"
          aria-label={props.passwordVisible ? "Нууц үг нуух" : "Нууц үг харах"}
          aria-pressed={props.passwordVisible}
          onClick={() => props.setPasswordVisible(!props.passwordVisible)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            {props.passwordVisible ? (
              <>
                <path d="M3 3l18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path
                  d="M10.6 10.7a2 2 0 002.7 2.7"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <path
                  d="M9.9 5.6A10.4 10.4 0 0121 12c-.5.9-1.2 1.8-2 2.6M6.1 6.2C4.4 7.5 3.2 9.1 2.5 12c1.7 4.5 5.4 7 9.5 7 1.5 0 2.9-.3 4.2-.9"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <path
                  d="M2.5 12C4.2 7.5 7.9 5 12 5s7.8 2.5 9.5 7c-1.7 4.5-5.4 7-9.5 7s-7.8-2.5-9.5-7z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
              </>
            )}
          </svg>
        </button>
      </div>
    </div>
  );
}
