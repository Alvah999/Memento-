import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { AppearanceSwitcher } from "../appearance";
import { useT } from "../lib/i18n";
import "./living-door.css";

type DoorTone = "idle" | "focused" | "typing" | "busy" | "error" | "success";

/** Visual Living Door shell — form content renders inside the door, not beside it. */
export function LivingDoorLayout({
  mode = "login",
  unlocked = false,
  tone = "idle",
  children,
}: {
  mode?: "login" | "register";
  unlocked?: boolean;
  tone?: DoorTone;
  children: ReactNode;
}) {
  const t = useT();
  const classes = [
    "living-door",
    mode === "register" ? "is-register" : "is-login",
    unlocked ? "unlocked" : "",
    tone !== "idle" ? `is-${tone}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="living-root">
      <Link to="/login" className="living-brand" aria-label={t("auth.brandMark")}>
        <span aria-hidden="true">M</span>
        {t("auth.brandMark")}
      </Link>
      <div className="living-top-tools">
        <LanguageSwitcher className="living-lang-switcher" />
        <AppearanceSwitcher />
      </div>

      <div className="living-stage">
        <div className={classes} role="presentation">
          <div className="living-door-glow" aria-hidden="true" />
          <div className="living-door-leaf living-door-leaf-left" aria-hidden="true">
            <i />
          </div>
          <div className="living-door-leaf living-door-leaf-right" aria-hidden="true">
            <i />
          </div>

          <div className="living-door-panel auth-panel-enter">
            <div className="living-door-crest" aria-hidden="true">
              <svg className="living-door-svg" viewBox="0 0 28 32" fill="none">
                <rect x="3" y="2" width="22" height="28" rx="3" fill="#EDE8FC" stroke="currentColor" strokeWidth="1.6" />
                <g className="living-door-svg-leaf">
                  <rect x="4" y="3" width="20" height="26" rx="2" fill="currentColor" />
                  <circle cx="20.5" cy="16" r="1.6" fill="#FCE09D" />
                </g>
              </svg>
            </div>
            <p className="living-door-kicker">{t("auth.studio")}</p>
            {children}
          </div>
        </div>
        <p className="living-tagline">{t("auth.tagline")}</p>
        <p className="living-footer">{t("auth.footer")}</p>
      </div>
    </div>
  );
}
