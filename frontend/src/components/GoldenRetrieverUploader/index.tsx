import {
  ChangeEvent,
  DragEvent,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { FileText, Trash2, Upload, UploadCloud, X } from "lucide-react";
import { ApiError } from "../../api";
import { useLocale } from "../../lib/i18n";
import { dataBackend } from "../../lib/supabase/client";
import { DogCharacter } from "./DogCharacter";
import { SteakMark, steakScaleForSize } from "./SteakMark";
import type { DogMood, Point, QueueItem, RetrieverRig } from "./types";
import { fileKey, formatBytes, uploadAttachmentWithProgress, type UploadResult } from "./uploadApi";
import "./styles.css";

type Props = {
  onUploaded: (result: UploadResult) => void;
  onError?: (message: string) => void;
  onToast?: (text: string, bad?: boolean) => void;
  projectId?: string | null;
  compact?: boolean;
  rig?: RetrieverRig;
};

const uploadLabels = {
  en: { choose: "Choose files", upload: "Upload", cancel: "Cancel upload", retry: "Retry upload", uploading: "Uploading",
    done: "Uploaded", cancelled: "Upload cancelled", failure: "Upload failed", duplicate: "This file is already queued.",
    remove: "Remove", clear: "Clear queue", name: "Name", add: "Add files", throw: "Aim with arrow keys and press Enter to upload" },
  mn: { choose: "Файл сонгох", upload: "Байршуулах", cancel: "Байршуулалтыг цуцлах", retry: "Дахин байршуулах", uploading: "Байршуулж байна",
    done: "Байршуулсан", cancelled: "Байршуулалтыг цуцалсан", failure: "Байршуулахад алдаа гарлаа", duplicate: "Энэ файл аль хэдийн жагсаалтад байна.",
    remove: "Хасах", clear: "Бүгдийг хасах", name: "Нэр", add: "Файл нэмэх", throw: "Сумтай товчоор чиглүүлж Enter дарж байршуулна" },
};

const STAGE = { w: 520, h: 380 };
const MOUTH: Point = { x: 260, y: 220 };
const STEAK_HOME: Point = { x: 118, y: 200 };
const CATCH_RADIUS = 42;
const ASSIST_RADIUS = 72;

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function moodFromQueue(count: number, hasActive: boolean): DogMood {
  if (!hasActive || count === 0) return "sleeping";
  if (count > 1) return "excited";
  return "hungry";
}

export function GoldenRetrieverUploader({ onUploaded, onError, onToast, projectId = null, compact = false, rig }: Props) {
  const { locale } = useLocale();
  const copy = uploadLabels[locale];
  const reportsBytes = dataBackend() === "django";
  const uid = useId().replace(/:/g, "");
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<SVGSVGElement>(null);
  const rafRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const moodRef = useRef<DogMood>("sleeping");
  const reduced = useRef(prefersReducedMotion());
  const transfer = useRef<AbortController>();
  const mounted = useRef(true);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [mood, setMood] = useState<DogMood>("sleeping");
  const [progress, setProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [steak, setSteak] = useState<Point>(STEAK_HOME);
  const [steakRot, setSteakRot] = useState(-12);
  const [dragging, setDragging] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [showFolderCheck, setShowFolderCheck] = useState(false);
  const [status, setStatus] = useState<"cancelled" | "failure" | "done" | "">("");
  const [rigFailed, setRigFailed] = useState(false);
  const [stageVisible, setStageVisible] = useState(!document.hidden);
  const [systemReduced, setSystemReduced] = useState(prefersReducedMotion);

  const active = queue.find((item) => item.key === activeKey) || queue[0] || null;

  const setMoodSafe = useCallback((next: DogMood) => {
    moodRef.current = next;
    setMood(next);
  }, []);

  const clearRaf = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const lookAt = useCallback((point: Point) => {
    const dx = (point.x - MOUTH.x) / 160;
    const dy = (point.y - MOUTH.y) / 120;
    setLook({
      x: Math.max(-1, Math.min(1, dx)),
      y: Math.max(-1, Math.min(1, dy)),
    });
  }, []);

  const resetSteak = useCallback(() => {
    setSteak(STEAK_HOME);
    setSteakRot(-12);
    lookAt(STEAK_HOME);
  }, [lookAt]);

  useEffect(() => {
    if (busyRef.current) return;
    if (!active) {
      setMoodSafe("sleeping");
      setShowFolderCheck(false);
      setProgress(0);
      resetSteak();
      setLook({ x: 0, y: 0.15 });
      return;
    }
    if (moodRef.current === "success" || moodRef.current === "satisfied" || moodRef.current === "chewing") return;
    if (moodRef.current === "aiming" || moodRef.current === "catching" || moodRef.current === "disappointed") return;
    setMoodSafe(moodFromQueue(queue.length, true));
    resetSteak();
  }, [active, queue.length, resetSteak, setMoodSafe]);

  function clientToSvg(clientX: number, clientY: number): Point {
    const stage = stageRef.current;
    if (!stage) return { ...STEAK_HOME };
    const rect = stage.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) * STAGE.w) / rect.width,
      y: ((clientY - rect.top) * STAGE.h) / rect.height,
    };
  }

  function applyAim(raw: Point) {
    const clamped = {
      x: Math.max(36, Math.min(240, raw.x)),
      y: Math.max(80, Math.min(300, raw.y)),
    };
    const dx = MOUTH.x - clamped.x;
    const dy = MOUTH.y - clamped.y;
    const dist = Math.hypot(dx, dy);
    let next = clamped;
    if (dist < ASSIST_RADIUS && dist > 0) {
      const pull = Math.pow(1 - dist / ASSIST_RADIUS, 1.45) * 0.4;
      next = { x: clamped.x + dx * pull, y: clamped.y + dy * pull };
    }
    setSteak(next);
    const pullBack = STEAK_HOME.x - next.x;
    setSteakRot(-12 - pullBack * 0.12 + (STEAK_HOME.y - next.y) * 0.05);
    lookAt(next);
  }

  function enqueueFiles(files: FileList | File[]) {
    if (busyRef.current) return;
    const list = Array.from(files);
    if (!list.length) return;
    setQueue((prev) => {
      const existing = new Set(prev.map((item) => item.key));
      const next = [...prev];
      for (const file of list) {
        const key = fileKey(file);
        if (existing.has(key)) {
          onToast?.(copy.duplicate, true);
          continue;
        }
        existing.add(key);
        next.push({ key, file, name: file.name.replace(/\.[^.]+$/, "") || file.name });
      }
      if (next.length && !activeKey) setActiveKey(next[0].key);
      return next;
    });
  }

  function removeItem(key: string) {
    if (busyRef.current) return;
    setQueue((prev) => {
      const next = prev.filter((item) => item.key !== key);
      if (activeKey === key) setActiveKey(next[0]?.key || null);
      return next;
    });
  }

  function clearQueue() {
    if (busyRef.current) return;
    setQueue([]);
    setActiveKey(null);
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) enqueueFiles(event.target.files);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files?.length) enqueueFiles(event.dataTransfer.files);
  }

  async function runUpload(item: QueueItem) {
    const controller = new AbortController();
    transfer.current = controller;
    busyRef.current = true;
    setStatus("");
    setShowFolderCheck(false);
    setProgress(0);
    setMoodSafe("chewing");
    try {
      const result = await uploadAttachmentWithProgress(item.file, {
        name: item.name.trim() || item.file.name,
        projectId,
        signal: controller.signal,
        onProgress: (percent) => { if (mounted.current && reportsBytes) setProgress(Math.min(99, percent)); },
      });
      if (!mounted.current) return;
      transfer.current = undefined;
      setProgress(100);
      setMoodSafe("success");
      setShowFolderCheck(true);
      setStatus("done");
      onToast?.(copy.done);
      onUploaded(result);

      await wait(reduced.current ? 200 : 900);
      if (!mounted.current) return;
      const next = queue.filter((row) => row.key !== item.key);
      setActiveKey(next[0]?.key || null);
      setQueue((rows) => rows.filter((row) => row.key !== item.key));
      setMoodSafe(next.length ? moodFromQueue(next.length, true) : "satisfied");
      if (next.length) { setShowFolderCheck(false); resetSteak(); }
      setProgress(0);
    } catch (error) {
      if (!mounted.current) return;
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        setStatus("cancelled");
        setMoodSafe(moodFromQueue(queue.length, true));
      } else {
        setStatus("failure");
        setMoodSafe("disappointed");
        const message = error instanceof ApiError ? error.message : copy.failure;
        onError?.(message);
        onToast?.(message, true);
      }
      setProgress(0);
      resetSteak();
    } finally {
      transfer.current = undefined;
      busyRef.current = false;
    }
  }

  function cancelUpload() {
    if (transfer.current) { transfer.current.abort(); return; }
    if (moodRef.current !== "catching") return;
    clearRaf();
    busyRef.current = false;
    setStatus("cancelled");
    setMoodSafe(moodFromQueue(queue.length, Boolean(active)));
    resetSteak();
  }

  function animateThrow(from: Point, to: Point, onDone: (hit: boolean) => void) {
    clearRaf();
    if (reduced.current) {
      setSteak(to);
      onDone(Math.hypot(to.x - MOUTH.x, to.y - MOUTH.y) <= CATCH_RADIUS);
      return;
    }
    const start = performance.now();
    const duration = 420;
    const ctrl = {
      x: (from.x + to.x) / 2,
      y: Math.min(from.y, to.y) - 48,
    };
    function frame(now: number) {
      const t = Math.min(1, (now - start) / duration);
      const u = 1 - t;
      const x = u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x;
      const y = u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y;
      const tx = 2 * (1 - t) * (ctrl.x - from.x) + 2 * t * (to.x - ctrl.x);
      const ty = 2 * (1 - t) * (ctrl.y - from.y) + 2 * t * (to.y - ctrl.y);
      setSteak({ x, y });
      setSteakRot((Math.atan2(ty, tx) * 180) / Math.PI);
      lookAt({ x, y });
      if (t < 1) rafRef.current = requestAnimationFrame(frame);
      else {
        rafRef.current = null;
        onDone(Math.hypot(to.x - MOUTH.x, to.y - MOUTH.y) <= CATCH_RADIUS);
      }
    }
    rafRef.current = requestAnimationFrame(frame);
  }

  function retrieveSteak(from: Point) {
    clearRaf();
    setMoodSafe("disappointed");
    if (reduced.current) {
      resetSteak();
      setMoodSafe(moodFromQueue(queue.length, true));
      busyRef.current = false;
      return;
    }
    const start = performance.now();
    const duration = 520;
    function frame(now: number) {
      const t = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      setSteak({
        x: from.x + (STEAK_HOME.x - from.x) * ease,
        y: from.y + (STEAK_HOME.y - from.y) * ease,
      });
      setSteakRot(-12 + Math.sin(ease * Math.PI) * 18);
      lookAt({
        x: from.x + (STEAK_HOME.x - from.x) * ease,
        y: from.y + (STEAK_HOME.y - from.y) * ease,
      });
      if (t < 1) rafRef.current = requestAnimationFrame(frame);
      else {
        rafRef.current = null;
        resetSteak();
        setMoodSafe(moodFromQueue(queue.length, true));
        busyRef.current = false;
      }
    }
    rafRef.current = requestAnimationFrame(frame);
  }

  function throwSteak(target = MOUTH) {
    if (!active || busyRef.current) return;
    if (moodRef.current !== "aiming" && moodRef.current !== "hungry" && moodRef.current !== "excited") return;
    busyRef.current = true;
    setDragging(false);
    setMoodSafe("catching");
    const from = { ...steak };
    const aimed = { ...target };
    // Magnetic catch assist on release
    if (Math.hypot(aimed.x - MOUTH.x, aimed.y - MOUTH.y) < ASSIST_RADIUS * 0.85) {
      aimed.x = MOUTH.x;
      aimed.y = MOUTH.y;
    }
    animateThrow(from, aimed, (hit) => {
      if (hit) {
        setSteak(MOUTH);
        void runUpload(active);
      } else {
        retrieveSteak(aimed);
      }
    });
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!active || busyRef.current) return;
    if (moodRef.current === "chewing" || moodRef.current === "catching" || moodRef.current === "success") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    setMoodSafe("aiming");
    applyAim(clientToSvg(event.clientX, event.clientY));
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!dragging || moodRef.current !== "aiming") return;
    applyAim(clientToSvg(event.clientX, event.clientY));
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!dragging) return;
    setDragging(false);
    const pt = clientToSvg(event.clientX, event.clientY);
    applyAim(pt);
    // Pull-back throw: release aims toward mouth from drag vector
    const pull = {
      x: STEAK_HOME.x - steak.x,
      y: STEAK_HOME.y - steak.y,
    };
    const power = Math.hypot(pull.x, pull.y);
    if (power < 12) {
      setMoodSafe(moodFromQueue(queue.length, true));
      resetSteak();
      return;
    }
    const target = {
      x: STEAK_HOME.x + pull.x * 1.35,
      y: STEAK_HOME.y + pull.y * 1.35,
    };
    target.x = Math.max(80, Math.min(420, target.x));
    target.y = Math.max(60, Math.min(320, target.y));
    throwSteak(target);
  }

  function onStageKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (!active || busyRef.current) return;
    if (moodRef.current === "chewing" || moodRef.current === "catching") return;
    const step = event.shiftKey ? 16 : 8;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"].includes(event.key)) {
      event.preventDefault();
      if (moodRef.current !== "aiming") setMoodSafe("aiming");
      const next = { ...steak };
      if (event.key === "ArrowUp" || event.key === "w") next.y -= step;
      if (event.key === "ArrowDown" || event.key === "s") next.y += step;
      if (event.key === "ArrowLeft" || event.key === "a") next.x -= step;
      if (event.key === "ArrowRight" || event.key === "d") next.x += step;
      applyAim(next);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (moodRef.current !== "aiming") setMoodSafe("aiming");
      throwSteak(MOUTH);
    }
  }

  async function directUpload() {
    if (!active || busyRef.current) return;
    setDragging(false);
    await runUpload(active);
  }

  useEffect(() => {
    mounted.current = true;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => {
      reduced.current = media.matches;
      setSystemReduced(media.matches);
    };
    let inViewport = true;
    const onVisibility = () => setStageVisible(!document.hidden && inViewport);
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      onVisibility();
    }) : undefined;
    if (stageRef.current) observer?.observe(stageRef.current);
    media.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted.current = false;
      transfer.current?.abort();
      clearRaf();
      observer?.disconnect();
      media.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [clearRaf]);

  const isBusy =
    mood === "catching" || mood === "chewing" || mood === "success";
  const uploadAction = status === "failure" ? copy.retry : copy.upload;

  return (
    <div className={`gr-uploader${compact ? " is-compact" : ""}`} aria-busy={isBusy}>
      <input
        ref={inputRef}
        id={`gr-file-${uid}`}
        className="gr-input"
        type="file"
        multiple
        disabled={isBusy}
        onChange={onInputChange}
        tabIndex={-1}
        aria-hidden="true"
      />

      <aside className="gr-controls">
        <div className="gr-controls-top">
          <div className="gr-heading">
            <h2>{copy.choose}</h2>
            {mood === "catching" || mood === "chewing" ? <button type="button" className="btn ghost"
              onClick={cancelUpload}>{copy.cancel}</button> :
            <button
              type="button"
              className="btn ghost icon-only gr-direct"
              aria-label={uploadAction}
              title={uploadAction}
              disabled={!active || isBusy}
              onClick={() => void directUpload()}
            >
              <Upload size={16} strokeWidth={1.9} />
            </button>}
          </div>

          {!queue.length ? (
            <div
              className={`gr-drop${dragOver ? " is-dragover" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={copy.choose}
              onClick={() => !isBusy && inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  inputRef.current?.click();
                }
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
            >
              <span className="gr-drop-icon" aria-hidden="true">
                <UploadCloud size={22} strokeWidth={1.8} />
              </span>
              <strong>{copy.choose}</strong>
            </div>
          ) : (
            <ul className="gr-queue">
              {queue.map((item) => (
                <li key={item.key} className={`gr-queue-item${item.key === active?.key ? " is-active" : ""}`}>
                  <button
                    type="button"
                    className="gr-queue-select"
                    disabled={isBusy}
                    onClick={() => {
                      if (!isBusy) setActiveKey(item.key);
                    }}
                  >
                    <FileText size={16} strokeWidth={1.8} aria-hidden="true" />
                    <span className="gr-queue-meta">
                      <strong title={item.file.name}>{item.file.name}</strong>
                      <span className="muted">{formatBytes(item.file.size)}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn ghost icon-only"
                    aria-label={copy.remove}
                    disabled={isBusy}
                    onClick={() => removeItem(item.key)}
                  >
                    <X size={15} strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {active ? (
            <label className="field">
              <span>{copy.name}</span>
              <input
                value={active.name}
                disabled={isBusy}
                onChange={(event) => {
                  const value = event.target.value;
                  setQueue((prev) => prev.map((item) => (item.key === active.key ? { ...item, name: value } : item)));
                }}
              />
            </label>
          ) : null}

          {queue.length > 0 ? (
            <div className="gr-queue-actions">
              <button type="button" className="btn ghost" aria-label={copy.add} disabled={isBusy} onClick={() => inputRef.current?.click()}>
                +
              </button>
              <button
                type="button"
                className="btn ghost gr-bulk-delete"
                disabled={isBusy}
                onClick={clearQueue}
                aria-label={copy.clear}
                title={copy.clear}
              >
                <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                <span>{copy.clear}</span>
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      <section className="gr-arena" aria-label={copy.choose} data-motion-paused={!stageVisible}>
        <svg
          ref={stageRef}
          className="gr-stage"
          viewBox={`0 0 ${STAGE.w} ${STAGE.h}`}
          role="group"
          tabIndex={0}
          aria-label={copy.throw}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDragging(false)}
          onKeyDown={onStageKeyDown}
        >
          <rect width={STAGE.w} height={STAGE.h} rx="16" fill="var(--gr-surface)" />
          <rect x="12" y="12" width={STAGE.w - 24} height={STAGE.h - 24} rx="14" fill="var(--gr-mist)" stroke="var(--gr-line)" />

          {rig && !rigFailed ? <foreignObject x={165} y={124} width={190} height={195} aria-hidden="true">
            <rig.Renderer asset={rig.asset} pose={mood} lookX={look.x} lookY={look.y} progress={progress}
              paused={!stageVisible || systemReduced} onUnavailable={() => setRigFailed(true)} />
          </foreignObject> : <DogCharacter
            mood={mood}
            lookX={look.x}
            lookY={look.y}
            progress={progress}
            showFolderCheck={showFolderCheck}
          />}

          {active ? (
            <SteakMark
              x={steak.x}
              y={steak.y}
              scale={steakScaleForSize(active.file.size)}
              rotation={steakRot}
              dragging={dragging}
            />
          ) : null}
        </svg>
        <div className="gr-arena-footer">
          <span role="status">{mood === "chewing" ? copy.uploading : status && copy[status]}</span>
          {mood === "chewing" && reportsBytes && <span className="gr-percent">{Math.round(progress)}%</span>}
        </div>
      </section>
    </div>
  );
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export type { UploadResult };
