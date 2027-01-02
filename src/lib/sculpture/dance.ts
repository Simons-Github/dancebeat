import type { SculptureScene } from "@/theme";
import { MotionTrack, type CoachSide, type MotionSample } from "../coach3d/motion";
import type { Choreography } from "../types";
import { blendSamples } from "./blend";
import { sceneOf } from "./palette";
import { HandPath } from "./path";
import { bestSection } from "./section";

/** One dance, prepared for the scene: the coach's motion, the paths of the arms, the colors. */
export interface Dance {
  track: { at(timeMs: number): MotionSample };
  path: HandPath;
  scene: SculptureScene;
  /** First and last move. */
  firstMs: number;
  lastMs: number;
  /** Only for a dance that repeats: maps any time to one between `firstMs` and `lastMs`. */
  wrap?: (timeMs: number) => number;
}

/** The band starts this long before the first move and ends this long after the last one. */
const AROUND_MS = 1500;
/** The end of a loop blends into its start over this time. */
const BLEND_MS = 600;

const ready = new WeakMap<Choreography["frames"], Map<string, Dance>>();
const loops = new WeakMap<Dance, Dance>();

/** Null for choreographies without 3D poses: there is no coach to draw and no path to follow. */
export function danceOf(choreo: Choreography, side: CoachSide = "front"): Dance | null {
  if (!MotionTrack.supports(choreo) || !choreo.moves.length) return null;
  let known = ready.get(choreo.frames);
  if (!known) ready.set(choreo.frames, (known = new Map<string, Dance>()));
  const key = `${side} ${choreo.accentColor} ${choreo.secondaryColor}`;
  const found = known.get(key);
  if (found) return found;
  const track = new MotionTrack(choreo.frames, side);
  const firstMs = choreo.moves[0]!.timeMs;
  const lastMs = choreo.moves.at(-1)!.timeMs;
  const path = new HandPath(track, Math.max(0, firstMs - AROUND_MS), lastMs + AROUND_MS);
  const dance = { track, path, scene: sceneOf(choreo), firstMs, lastMs };
  known.set(key, dance);
  return dance;
}

/** The liveliest stretch of a dance, repeating without a jump (menu). */
export function loopOf(dance: Dance): Dance {
  const known = loops.get(dance);
  if (known) return known;
  const { fromMs, toMs } = bestSection(dance.path, { at: () => 1 }, dance.firstMs, dance.lastMs);
  const length = toMs - fromMs;
  const track = {
    at(timeMs: number): MotionSample {
      const now = dance.track.at(timeMs);
      const left = toMs - timeMs;
      if (left > BLEND_MS) return now;
      const k = 1 - Math.max(0, left) / BLEND_MS;
      return blendSamples(now, dance.track.at(fromMs), k * k * (3 - 2 * k));
    },
  };
  const loop: Dance = {
    track,
    path: new HandPath(track, fromMs, toMs),
    scene: dance.scene,
    firstMs: fromMs,
    lastMs: toMs,
    wrap: (t) => fromMs + ((((t - fromMs) % length) + length) % length),
  };
  loops.set(dance, loop);
  return loop;
}
