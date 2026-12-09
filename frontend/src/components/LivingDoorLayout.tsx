import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { AppearanceSwitcher } from "../appearance";
import { useT } from "../lib/i18n";
import { MementosLogo } from "./brand/MementosLogo";
import { LivingDoorBackdrop } from "./LivingDoorBackdrop";
import { BeyondTheDoor, canPlayDoorOpening, type DoorRig } from "./BeyondTheDoor";
import "./living-door.css";

type DoorTone = "idle" | "focused" | "typing" | "busy" | "error" | "success";

/** Shared authentication layout for login, registration and recovery. */
export function LivingDoorLayout({
  mode = "login",
  unlocked = false,
  tone = "idle",
  showOpening = false,
  doorRig,
  children,
}: {
  mode?: "login" | "register";
  unlocked?: boolean;
  tone?: DoorTone;
  showOpening?: boolean;
  doorRig?: DoorRig;
  children: ReactNode;
}) {
  const t = useT();
  const [opening, setOpening] = useState(() => showOpening && canPlayDoorOpening());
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
      {opening && showOpening ? <BeyondTheDoor rig={doorRig} finish={() => setOpening(false)} /> : <>
      <LivingDoorBackdrop />
      <Link to="/login" className="living-brand" aria-label={t("auth.brandMark")} data-ink-quiet>
        <MementosLogo variant="stack" className="living-brand-logo" title={t("auth.brandMark")} />
      </Link>
      <div className="living-top-tools" data-ink-quiet>
        <LanguageSwitcher className="living-lang-switcher" />
        <AppearanceSwitcher />
      </div>

      <div className="living-stage">
        <div className={classes} role="presentation">
          <div className="living-door-panel" data-ink-quiet>
            {children}
          </div>
        </div>
      </div>
      </>}
    </div>
  );
}
