import { useCallback, useEffect, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { useLocale } from "../lib/i18n";

/** A renderer consumes a normalized playhead and can surface a failed rig load. */
export type DoorRigProps = {
  asset: { src: string; approach: string; open: string; cross: string };
  progress: number;
  paused: boolean;
  onUnavailable: () => void;
};
export type DoorRig = { asset: DoorRigProps["asset"]; Renderer: ComponentType<DoorRigProps> };
const storageKey = "mementos.auth.openingSeen";
const motionQuery = "(prefers-reduced-motion: reduce)";

export function canPlayDoorOpening() {
  if (matchMedia(motionQuery).matches) return false;
  try { return sessionStorage.getItem(storageKey) !== "1"; }
  catch { return true; }
}

export function BeyondTheDoor({ finish, rig }: { finish: () => void; rig?: DoorRig }) {
  const { locale } = useLocale();
  const [progress, setProgress] = useState(0);
  const [crossingProgress, setCrossingProgress] = useState(.66);
  const [assetFailed, setAssetFailed] = useState(false);
  const [paused, setPaused] = useState(document.hidden);
  const viewport = useRef<HTMLDivElement>(null);
  const onFinish = useRef(finish);
  onFinish.current = finish;

  const complete = useCallback(() => {
    try { sessionStorage.setItem(storageKey, "1"); } catch { /* Session storage can be disabled. */ }
    onFinish.current();
  }, []);

  useEffect(() => {
    const motion = matchMedia(motionQuery);
    const onMotion = () => { if (motion.matches) onFinish.current(); };
    const onVisibility = () => setPaused(document.hidden);
    motion.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      motion.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const crossing = progress >= .66;
  const usesRig = Boolean(rig) && !assetFailed;
  useEffect(() => {
    if (!crossing || paused) return;
    const transition = window.setTimeout(complete, 720);
    let frame = 0;
    if (usesRig) {
      setCrossingProgress(.66);
      const started = performance.now();
      const advance = (now: number) => {
        setCrossingProgress(Math.min(1, .66 + .34 * (now - started) / 720));
        if (now - started < 720) frame = requestAnimationFrame(advance);
      };
      frame = requestAnimationFrame(advance);
    }
    return () => {
      window.clearTimeout(transition);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [complete, crossing, paused, usesRig]);

  const title = locale === "mn" ? "Хаалганы цаана" : "Beyond the Door";
  const skip = locale === "mn" ? "Алгасах" : "Skip";
  return <div ref={viewport} className="beyond-door" tabIndex={0} aria-label={title}
    onScroll={(event) => {
      const element = event.currentTarget;
      setProgress(Math.min(1, element.scrollTop / Math.max(1, element.scrollHeight - element.clientHeight)));
    }}
    onKeyDown={(event) => {
      if (event.key === "Escape") complete();
      if (event.key === "PageDown" || event.key === "PageUp" || event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        viewport.current?.scrollBy(0, (event.key.endsWith("Down") ? 1 : -1) * (event.key.startsWith("Page") ? 420 : 115));
      }
    }}>
    <div className="beyond-door-runway">
      <div className={`beyond-door-scene${crossing ? " is-crossing" : ""}`}
        style={{ "--door-approach": Math.min(1, progress / .66), "--door-hinge": Math.max(0, Math.min(1, (progress - .42) / .24)) } as CSSProperties}>
        <button className="btn beyond-door-skip" type="button" onClick={complete}>{skip}</button>
        {rig && usesRig ? <rig.Renderer asset={rig.asset} progress={crossing ? crossingProgress : progress}
          paused={paused} onUnavailable={() => setAssetFailed(true)} />
          : <div className="beyond-door-atmosphere" aria-hidden="true">
            <div className="beyond-door-frame"><span className="living-door-leaf living-door-leaf-left"><i /></span></div>
          </div>}
      </div>
    </div>
  </div>;
}
