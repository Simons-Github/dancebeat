import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

import { PaceMeter } from "@/lib/coach3d/pace";
import type { GlowJoint } from "@/lib/coach3d/joints";
import type { Cut } from "@/lib/sculpture/cuts";
import type { Dance } from "@/lib/sculpture/dance";
import type { DanceQuality } from "@/lib/sculpture/quality";
import type { DanceSection } from "@/lib/sculpture/section";
import type { Insets, SculptureStage, StageMode } from "@/lib/sculpture/stage";
import { cn } from "@/lib/utils";

interface SculptureViewProps {
  mode: StageMode;
  dance: Dance;
  quality?: DanceQuality | null;
  /** Stretch of the dance in the sculpture (mode `result`). */
  section?: DanceSection;
  /** Name of the song, engraved in the disc, and its tempo, which the disc turns with. */
  title: string;
  bpm: number;
  /** Somebody dances along: the disc is a quiet floor that lights up with the chrome. */
  quiet?: boolean;
  /** The camera cut at a song time, read once per drawn frame; null: the view of the mode. */
  cuts?: (timeMs: number) => Cut | null;
  /** Song time, read once per drawn frame. Keep its identity stable. */
  timeMs: () => number;
  label: string;
  /** Edges covered by text and buttons, read once per drawn frame. */
  free: () => Insets;
  /** Joints that light up, 0..1, read once per drawn frame. */
  glow?: () => Partial<Record<GlowJoint, number>>;
  /** A new id makes drops fly from the hands; `great` also throws out chrome and the coach beams. */
  hit?: { id: number; great: boolean; gold: boolean } | null;
  /** Upper limit of the pixel density (the game leaves room for the pose detection). */
  maxPixelRatio?: number;
  /** Receives the stage while it is on screen (for the poster). */
  onStage?: (stage: SculptureStage | null) => void;
  /** No WebGL, or the files are not there: the screen shows something else instead. */
  onFailed: () => void;
  className?: string;
}

/**
 * The shared 3D scene inside a screen (lib/sculpture/host.ts). One animation loop, no React render
 * per frame.
 */
export function SculptureView(props: SculptureViewProps) {
  const { mode, dance, quality = null, section, title, bpm, label, hit = null, className } = props;
  const { maxPixelRatio = 2, quiet } = props;
  const calm = useReducedMotion() ?? false;
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<SculptureStage | null>(null);
  const [state, setState] = useState<"loading" | "3d">("loading");
  const latest = useRef({ ...props, calm });
  latest.current = { ...props, calm };
  const dragging = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (state === "3d")
      stageRef.current?.show({ mode, dance, quality, section, title, bpm, quiet });
  }, [state, mode, dance, quality, section, title, bpm, quiet]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!hit || !stage) return;
    stage.hit(latest.current.timeMs(), hit);
    if (hit.great) stage.figure.cheer();
  }, [hit]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let gone = false;
    let raf = 0;
    let release = () => {};
    const pace = new PaceMeter();
    const size = new ResizeObserver(() =>
      stageRef.current?.resize(box.clientWidth, box.clientHeight, maxPixelRatio),
    );
    const onLost = () => latest.current.onFailed();
    void import("@/lib/sculpture/host")
      .then((m) => (gone ? null : m.claimStage(box)))
      .then(
        (claim) => {
          if (!claim) return;
          if (gone) return claim.release();
          const { stage } = claim;
          stage.canvas.addEventListener("webglcontextlost", onLost);
          release = () => {
            stage.canvas.removeEventListener("webglcontextlost", onLost);
            claim.release();
          };
          stageRef.current = stage;
          const now = latest.current;
          box.dataset["figure"] = stage.figure.kind;
          stage.resize(box.clientWidth, box.clientHeight, maxPixelRatio);
          stage.show({
            mode: now.mode,
            dance: now.dance,
            quality: now.quality ?? null,
            section: now.section,
            title: now.title,
            bpm: now.bpm,
            quiet: now.quiet,
          });
          size.observe(box);
          now.onStage?.(stage);
          let last = 0;
          const loop = (frameMs: number) => {
            raf = requestAnimationFrame(loop);
            const now = latest.current;
            if (pace.tooSlow(frameMs)) stage.simplify();
            const levels = now.glow?.();
            if (levels) stage.figure.setGlow(levels);
            // The frame clock moves the camera and the transitions; the dance follows the song.
            const dt = last ? (frameMs - last) / 1000 : 0;
            last = frameMs;
            const timeMs = now.timeMs();
            const cut = now.cuts?.(timeMs);
            stage.render({
              timeMs,
              cut:
                cut && cut.shot !== "front"
                  ? { shot: cut.shot, k: (timeMs - cut.fromMs) / (cut.toMs - cut.fromMs) }
                  : null,
              dt,
              free: now.free(),
              calm: now.calm,
              dragging: dragging.current !== null,
            });
          };
          raf = requestAnimationFrame(loop);
          setState("3d");
        },
        () => {
          if (!gone) latest.current.onFailed();
        },
      );
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      size.disconnect();
      latest.current.onStage?.(null);
      stageRef.current = null;
      release();
    };
  }, [maxPixelRatio]);

  const turnable = mode === "result" || mode === "practice";
  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={label}
      data-coach={state}
      onPointerDown={(e) => {
        if (!turnable) return;
        dragging.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const from = dragging.current;
        if (!from) return;
        stageRef.current?.drag({ x: e.clientX - from.x, y: e.clientY - from.y });
        dragging.current = { x: e.clientX, y: e.clientY };
      }}
      onDoubleClick={() => turnable && stageRef.current?.face()}
      onPointerUp={() => (dragging.current = null)}
      onPointerCancel={() => (dragging.current = null)}
      className={cn(
        "overflow-hidden",
        turnable && "cursor-grab touch-none active:cursor-grabbing",
        className,
      )}
    />
  );
}
