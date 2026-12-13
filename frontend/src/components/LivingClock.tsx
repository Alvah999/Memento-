import { useEffect, useState } from "react";
import { useLocale } from "../lib/i18n";
import { localWallToIso, toZonedDateTimeInput } from "../lib/timezone";

export function LivingClock({ starts, ends }: { starts: string | null; ends: string | null }) {
  const { locale } = useLocale();
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    let timer: number | undefined;
    function update() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const instant = new Date();
      setNow(instant.toISOString());
      timer = window.setTimeout(update, 60000 - instant.getTime() % 60000);
    }
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.clearTimeout(timer);
    };
  }, []);

  const clock = toZonedDateTimeInput(now);
  const start = starts ? Date.parse(localWallToIso(clock.day, starts)) : 0;
  const end = ends ? Date.parse(localWallToIso(clock.day, ends)) : 0;
  const scheduled = Boolean(starts && ends && end > start);
  const progress = scheduled ? Math.round(Math.max(0, Math.min(100, 100 * (Date.parse(now) - start) / (end - start)))) : 0;
  const label = locale === "mn" ? "Ээлжийн явц" : "Scheduled shift progress";

  return <div className="workspace-clock-ring">
    <svg viewBox="0 0 100 100" role={scheduled ? "progressbar" : undefined}
      aria-hidden={scheduled ? undefined : true} aria-label={scheduled ? label : undefined}
      aria-valuemin={scheduled ? 0 : undefined} aria-valuemax={scheduled ? 100 : undefined}
      aria-valuenow={scheduled ? progress : undefined} focusable="false">
      <circle className="workspace-clock-track" cx="50" cy="50" r="46" />
      {scheduled && <circle className="workspace-clock-progress" cx="50" cy="50" r="46"
        pathLength="100" strokeDasharray={`${progress} 100`} transform="rotate(-90 50 50)" />}
    </svg>
    <time dateTime={now}>{clock.time}</time>
  </div>;
}
