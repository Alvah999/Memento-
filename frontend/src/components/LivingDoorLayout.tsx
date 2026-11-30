import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import "../auth/gatekeeper/gatekeeper.css";
import "./living-door.css";

/** Visual adaptation of upgrades-mementos; existing Supabase auth remains authoritative. */
export function LivingDoorLayout({
  title,
  variant = "login",
  unlocked = false,
  children,
}: {
  title: string;
  variant?: "login" | "register";
  unlocked?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="living-root">
      <Link to="/login" className="living-brand" aria-label="MEMENTOS нэвтрэх">
        <span>M</span>
        MEMENTOS
      </Link>
      <div className="living-stage">
        <div className="living-illustration" aria-hidden="true">
          <div className={"living-door" + (unlocked ? " unlocked" : "")}>
            <div className="living-glow" />
            <svg className="living-door-svg" viewBox="0 0 28 32" fill="none">
              <rect x="3" y="2" width="22" height="28" rx="3" fill="#EDE8FC" stroke="#7046E8" strokeWidth="1.6" />
              <g className="living-door-leaf">
                <rect x="4" y="3" width="20" height="26" rx="2" fill="#7046E8" />
                <circle cx="20.5" cy="16" r="1.6" fill="#FCE09D" />
              </g>
            </svg>
            <div className="living-leaf"><i /></div>
          </div>
          <p>YOUR WORKSPACE, ONE DOOR AWAY</p>
        </div>
        <main className="living-card">
          <div className="living-eyebrow">MEMENTOS · LIVING DOOR</div>
          <h1>{title}</h1>
          <p className="living-intro">
            {variant === "register"
              ? "Нэгдсэн ажлын орчинд бүртгүүлнэ үү. Зөвшөөрөл хүлээнэ."
              : "Ажлын орчиндоо нэвтрэх"}
          </p>
          {children}
        </main>
      </div>
    </div>
  );
}
