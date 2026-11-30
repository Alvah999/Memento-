import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { AppearanceSwitcher } from "../appearance";
import { useT } from "../lib/i18n";
import { MementosLogo } from "./brand/MementosLogo";
import { LivingDoorBackdrop } from "./LivingDoorBackdrop";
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
      <LivingDoorBackdrop />
      <Link to="/login" className="living-brand" aria-label={t("auth.brandMark")}>
        <MementosLogo variant="stack" className="living-brand-logo" title={t("auth.brandMark")} />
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
              <MementosLogo variant="stack" className="living-door-crest-logo" />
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
