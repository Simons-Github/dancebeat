import { useEffect, useMemo, useRef, useState } from "react";

import { MotionTrack, type CoachSide } from "@/lib/coach3d/motion";
import type { CoachStage } from "@/lib/coach3d/stage";
import type { GlowJoint } from "@/lib/coach3d/joints";
import { PaceMeter } from "@/lib/coach3d/pace";
import { beatPulse } from "@/lib/game/beat";
import { drawCoach } from "@/lib/game/draw";
import { coachPose, coachView } from "@/lib/game/pikto";
import type { Choreography } from "@/lib/types";
import { cn } from "@/lib/utils";
import { COACH3D } from "@/theme";

export type GlowLevels = Partial<Record<GlowJoint, number>>;

interface CoachViewProps {
  choreo: Choreography;
  /** Time of the pose to show, read once per drawn frame. Keep its identity stable. */
  timeMs: () => number;
  label: string;
  side?: CoachSide;
  /** Round stage under the figure; without it only the shadow is drawn. */
  floor?: boolean;
  /** Turn the figure by dragging. */
  turnable?: boolean;
  /** Poses of the player, drawn as a second figure next to the coach. */
  partner?: MotionTrack | null;
  /** Color of the second figure; default: the song's second color. */
  partnerColor?: string;
  /** Tempo for the light on the beat; 0 switches it off. */
  bpm?: number;
  /** Playback speed: keeps the light below the limit for flashes. */
  rate?: number;
  /** Joints that light up, 0..1, read once per drawn frame. */
  glow?: () => GlowLevels;
  /** A new number makes the coach beam once: the id of a great move. */
  cheer?: number | null;
  /** Upper limit of the pixel density (the game leaves room for the pose detection). */
  maxPixelRatio?: number;
  className?: string;
}

/**
 * The coach on a canvas: the 3D figure, loaded on demand, or the 2D figure for choreographies
 * without 3D poses and browsers without WebGL. One animation loop, no React render per frame;
 * nothing is drawn while the canvas is off screen or the page is hidden.
 */
export function CoachView({
  choreo,
  timeMs,
  label,
  side = "front",
  floor = false,
  turnable = false,
  partner = null,
  partnerColor,
  bpm = 0,
  rate = 1,
  glow,
  cheer = null,
  maxPixelRatio = 2,
  className,
}: CoachViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const has3d = useMemo(() => MotionTrack.supports(choreo), [choreo]);
  const flat = failed || !has3d;
  const track = useMemo(
    () => (flat ? null : new MotionTrack(choreo.frames, side)),
    [choreo, side, flat],
  );
  const stageRef = useRef<CoachStage | null>(null);
  const withPartner = partner !== null;
  /** Turn by dragging, in radians. */
  const turn = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: COACH3D.pitch });
  const { accentColor: accent, secondaryColor } = choreo;
  const secondary = partnerColor ?? secondaryColor;
  const now = { track, partner, bpm, rate, glow, timeMs, colors: { accent, secondary } };
  const latest = useRef(now);
  latest.current = now;

  useEffect(() => {
    if (cheer !== null) stageRef.current?.figure.cheer();
  }, [cheer]);

  // A new view starts facing the viewer again.
  useEffect(() => {
    turn.current = { yaw: 0, pitch: COACH3D.pitch };
  }, [side]);

  useEffect(() => stageRef.current?.setColors({ accent, secondary }), [accent, secondary]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || flat) return;
    let gone = false;
    let raf = 0;
    let stage: CoachStage | null = null;
    let onScreen = true;
    const pace = new PaceMeter();
    const size = new ResizeObserver(() => stage?.resize(canvas.clientWidth, canvas.clientHeight));
    const seen = new IntersectionObserver(([e]) => (onScreen = e?.isIntersecting ?? true));
    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    const loop = (frameMs: number) => {
      raf = requestAnimationFrame(loop);
      const now = latest.current;
      if (!stage || !onScreen || !now.track) return pace.reset();
      if (pace.tooSlow(frameMs)) stage.simplify(canvas.clientWidth, canvas.clientHeight);
      const t = now.timeMs();
      const levels = now.glow?.();
      if (levels) stage.figure.setGlow(levels);
      stage.orbit(turn.current.yaw, turn.current.pitch);
      stage.pulse(now.bpm > 0 ? beatPulse(t, now.bpm, now.rate) : 0);
      const g = now.partner;
      // No pose of the player at this time (outside the recording): only the coach.
      const shown = g && t >= g.startMs && t <= g.endMs ? g.at(t) : null;
      stage.render(now.track.at(t), shown);
    };
    void import("@/lib/coach3d/stage").then(
      async (m) => {
        await m.prepareBody();
        // Left while the figure was being built.
        if (gone) return;
        try {
          stage = new m.CoachStage(canvas, {
            colors: latest.current.colors,
            floor,
            maxPixelRatio,
            partner: withPartner,
          });
        } catch {
          setFailed(true); // no WebGL
          return;
        }
        stageRef.current = stage;
        canvas.dataset["figure"] = stage.figure.kind;
        canvas.addEventListener("webglcontextlost", onLost);
        stage.resize(canvas.clientWidth, canvas.clientHeight);
        size.observe(canvas);
        seen.observe(canvas);
        raf = requestAnimationFrame(loop);
        setReady(true);
      },
      () => {
        if (!gone) setFailed(true); // chunk not available (offline before the first use)
      },
    );
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      stage?.dispose();
      stageRef.current = null;
      setReady(false);
    };
    // Colors are set by the effect above; everything that changes per frame is read from `latest`.
  }, [flat, floor, withPartner, maxPixelRatio]);

  const view = useMemo(() => coachView(choreo.frames), [choreo]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !flat) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      drawCoach(canvas, coachPose(choreo.frames, latest.current.timeMs()), view, accent);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [flat, choreo, view, accent]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const rotate = turnable && !flat;
  return (
    <canvas
      // A canvas keeps its first context, and the stage gives its own up when it is disposed: the
      // 2D fallback and every new stage need a new element (same values as the effect above).
      key={flat ? "2d" : `3d-${floor}-${withPartner}-${maxPixelRatio}`}
      ref={canvasRef}
      role="img"
      aria-label={label}
      data-coach={flat ? "2d" : ready ? "3d" : "loading"}
      onPointerDown={(e) => {
        if (!rotate) return;
        drag.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        if (!from) return;
        turn.current.yaw -= (e.clientX - from.x) * COACH3D.turnPerPx;
        turn.current.pitch = Math.max(
          COACH3D.minPitch,
          Math.min(COACH3D.maxPitch, turn.current.pitch + (e.clientY - from.y) * COACH3D.turnPerPx),
        );
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => (turn.current = { yaw: 0, pitch: COACH3D.pitch })}
      className={cn(
        "transition-opacity duration-500",
        rotate && "cursor-grab touch-none active:cursor-grabbing",
        !flat && !ready && "opacity-0",
        className,
      )}
    />
  );
}
