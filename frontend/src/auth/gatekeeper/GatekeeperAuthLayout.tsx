import { ReactNode, useEffect, useRef } from "react";
import { CharacterSvg } from "./CharacterSvg";
import { GatekeeperApi, runGatekeeper } from "./runGatekeeper";
import "./gatekeeper.css";

type Props = {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  panel?: boolean;
  variant?: "login" | "register";
  onReady?: (api: GatekeeperApi) => void;
};

export function GatekeeperAuthLayout({
  title,
  children,
  footer,
  panel = false,
  variant = "login",
  onReady,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<GatekeeperApi | null>(null);

  useEffect(() => {
    if (!rootRef.current) return;
    const api = runGatekeeper(rootRef.current, { variant });
    apiRef.current = api;
    onReady?.(api);
    return () => {
      api.destroy();
      apiRef.current = null;
    };
  }, [onReady, variant]);

  return (
    <div className="gk-root" ref={rootRef} data-gk-variant={variant}>
      <canvas id="universe-canvas" className="gk-canvas" aria-hidden="true" />

      <button id="skip-welcome-btn" type="button" className="gk-skip" hidden>
        Алгасах →
      </button>

      <div id="welcome-banner" aria-live="polite" className="gk-welcome is-fading" hidden>
        <div className="gk-welcome-brand">MEMENTOS</div>
        <h2 id="welcome-greeting" className="font-editorial">
          Тавтай морил!
        </h2>
      </div>

      <header className="gk-brand-header"><strong>MEMENTOS</strong><p>Creative Workspace · Client Entrance</p></header>

      <main id="gatekeeper-stage" className="gk-stage">
        <div id="portal-frame" className="gk-portal" aria-hidden="true">
          <div className="gk-portal-halo" />
          <div id="portal-passage" className="gk-portal-passage">
            <div className="gk-portal-orb">
              <div className="gk-portal-orb-inner">
                <div className="gk-portal-orb-dot" />
              </div>
            </div>
          </div>
          <svg id="loading-ring" viewBox="0 0 404 550" className="gk-loading-ring" style={{ display: "none" }} aria-hidden="true">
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
              className="gk-loading-ring-spin"
            />
          </svg>
        </div>

        <CharacterSvg />

        <div id="auth-form-layer" className={`gk-form-layer${panel ? " is-panel" : ""}`}>
          <h1 className="font-editorial">{title}</h1>
          {children}
        </div>
      </main>

      {footer}
    </div>
  );
}
