import { useEffect, useRef, useState, type DragEvent } from "react";
import { BedDouble, Bone, Circle, Cookie, Hand, PawPrint, Pause, Play, Tag } from "lucide-react";
import { useLocale } from "../lib/i18n";
import { DogCharacter } from "./GoldenRetrieverUploader/DogCharacter";
import type { DogMood, RetrieverPose, RetrieverRig } from "./GoldenRetrieverUploader/types";

type Toy = "pet" | "fetch" | "bone" | "treat" | "collar" | "sleep";

const tools = [
  { id: "pet", Icon: Hand }, { id: "fetch", Icon: Circle }, { id: "bone", Icon: Bone },
  { id: "treat", Icon: Cookie }, { id: "collar", Icon: Tag }, { id: "sleep", Icon: BedDouble },
] as const;
const labels = {
  en: { puppy: "Puppy", pet: "Pet", fetch: "Fetch", bone: "Bone", treat: "Treat", collar: "Collar", sleep: "Bed", pause: "Pause motion", play: "Resume motion" },
  mn: { puppy: "Гөлөг", pet: "Илбэх", fetch: "Бөмбөг", bone: "Яс", treat: "Амттан", collar: "Хүзүүвч", sleep: "Ор", pause: "Хөдөлгөөн зогсоох", play: "Хөдөлгөөн үргэлжлүүлэх" },
};
const toyType = "application/x-mementos-puppy-toy";

export function KpiPuppy({ owner, rig }: { owner: string; rig?: RetrieverRig }) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const key = "mementos.kpi.puppy." + owner;
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [visible, setVisible] = useState(true);
  const [hidden, setHidden] = useState(document.hidden);
  const [pose, setPose] = useState<RetrieverPose>("idle");
  const [collar, setCollar] = useState(false);
  const [assetFailed, setAssetFailed] = useState(false);
  const [position, setPosition] = useState({ x: 0, direction: 1 });
  const stage = useRef<HTMLDivElement>(null);
  const target = useRef(0);
  const current = useRef(0);
  const frame = useRef(0);
  const stopped = paused || reduced || !visible || hidden;
  const mood: DogMood = pose === "sleep" ? "sleeping"
    : pose === "pet" || pose === "treat" ? "satisfied"
    : pose === "carry" || pose === "bone" ? "success" : "excited";

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(media.matches);
    const onVisibility = () => setHidden(document.hidden);
    media.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      media.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !stage.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || stopped || pose === "sleep") return;
    if (pose === "fetch" || pose === "carry" || pose === "pet" || pose === "bone" || pose === "treat") {
      const timer = window.setTimeout(() => setPose(pose === "fetch" ? "carry" : "idle"), pose === "fetch" ? 420 : 780);
      return () => window.clearTimeout(timer);
    }
  }, [enabled, pose, stopped]);

  useEffect(() => {
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [stopped, enabled]);

  function select(toy: Toy) {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (toy === "collar") { setCollar(!collar); return; }
    setPose(toy);
  }

  function follow(x: number) {
    if (stopped || !["idle", "walk", "trot", "run"].includes(pose)) return;
    target.current = x;
    if (frame.current) return;
    let previous = performance.now();
    const step = (now: number) => {
      const gap = target.current - current.current;
      if (Math.abs(gap) < 1) { setPose("idle"); frame.current = 0; return; }
      const gait = Math.abs(gap) > 34 ? "run" : Math.abs(gap) > 17 ? "trot" : "walk";
      const maxSpeed = gait === "run" ? 105 : gait === "trot" ? 75 : 42;
      const delta = Math.sign(gap) * Math.min(Math.abs(gap), maxSpeed * Math.min(32, now - previous) / 1000);
      previous = now;
      current.current += delta;
      setPose(gait);
      setPosition({ x: current.current, direction: Math.sign(gap) });
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    const toy = tools.find(({ id }) => id === event.dataTransfer.getData(toyType));
    if (!toy) return;
    event.preventDefault();
    select(toy.id);
  }

  return <div className="kpi-puppy">
    <button type="button" className="btn ghost" aria-expanded={enabled} onClick={() => {
      const next = !enabled;
      try { localStorage.setItem(key, next ? "1" : "0"); } catch { /* Preference remains available for this visit. */ }
      setEnabled(next);
      setPose("idle");
    }}><PawPrint size={16} aria-hidden="true" /> {copy.puppy}</button>
    {enabled && <>
      <div ref={stage} className={`kpi-puppy-stage pose-${pose}`} data-paused={stopped}
        onPointerMove={(event) => {
          if (event.pointerType === "touch") return;
          const rect = event.currentTarget.getBoundingClientRect();
          follow(Math.max(-28, Math.min(28, event.clientX - rect.left - rect.width / 2)));
        }}
        onPointerLeave={() => follow(0)} onDragOver={(event) => {
          if (event.dataTransfer.types.includes(toyType)) event.preventDefault();
        }} onDrop={drop}>
        <div className="kpi-puppy-figure" style={{ transform: `translateX(${position.x}px)` }}>
          {rig && !assetFailed ? <rig.Renderer asset={rig.asset} pose={pose} lookX={position.direction} lookY={0}
            progress={0} paused={stopped} collar={collar} onUnavailable={() => setAssetFailed(true)} />
            : <svg viewBox="170 133 185 185" width="80" height="80" aria-hidden="true">
              <DogCharacter mood={mood} lookX={position.direction * .5} companion collar={collar} />
            </svg>}
        </div>
        {(pose === "fetch" || pose === "carry") && <Circle className="kpi-puppy-ball" size={12} aria-hidden="true" />}
      </div>
      <div className="toolbar kpi-puppy-tools" role="group" aria-label={copy.puppy}>
        {tools.map(({ id, Icon }) => <button type="button" className="btn ghost icon-only" key={id}
          aria-label={copy[id]} title={copy[id]} aria-pressed={id === "collar" ? collar : undefined}
          draggable onDragStart={(event) => event.dataTransfer.setData(toyType, id)} onClick={() => select(id)}>
          <Icon size={17} aria-hidden="true" />
        </button>)}
        {!reduced && <button type="button" className="btn ghost icon-only" aria-label={paused ? copy.play : copy.pause}
          title={paused ? copy.play : copy.pause} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
        </button>}
      </div>
    </>}
  </div>;
}
