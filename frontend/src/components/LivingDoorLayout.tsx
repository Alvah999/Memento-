import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import "../auth/gatekeeper/gatekeeper.css";
import "./living-door.css";

/** Visual adaptation of upgrades-mementos; the existing Supabase auth remains authoritative. */
export function LivingDoorLayout({ title, variant = "login", unlocked = false, children }: {
  title: string; variant?: "login" | "register"; unlocked?: boolean; children: ReactNode;
}) {
  return (
    <div className="living-root">
      <Link to="/login" className="living-brand" aria-label="MEMENTOS нэвтрэх"><span>M</span>MEMENTOS</Link>
      <div className="living-stage">
        <div className="living-illustration" aria-hidden="true">
          <div className={"living-door" + (unlocked ? " unlocked" : "")}>
            <div className="living-glow" />
            <div className="living-leaf"><i /></div>
          </div>
          <p>YOUR WORKSPACE, ONE DOOR AWAY</p>
        </div>
        <main className="living-card">
          <div className="living-eyebrow">MEMENTOS · LIVING DOOR</div>
          <h1>{title}</h1>
          <p className="living-intro">{variant === "register" ? "Нэгдсэн ажлын орчинд бүртгүүлнэ үү." : "Ажлын орчиндоо нэвтрэх"}</p>
          {children}
        </main>
      </div>
    </div>
  );
}
