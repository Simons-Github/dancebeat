import type { SculptureScene } from "@/theme";
import { MotionTrack } from "../coach3d/motion";
import type { Choreography } from "../types";
import { sceneOf } from "./palette";
import { HandPath } from "./path";

/** One dance, prepared for the scene: the coach's motion, the paths of the arms, the colors. */
export interface Dance {
  track: MotionTrack;
  path: HandPath;
  scene: SculptureScene;
  /** First and last move. */
  firstMs: number;
  lastMs: number;
}

/** The band starts this long before the first move and ends this long after the last one. */
const AROUND_MS = 1500;

const ready = new WeakMap<Choreography["frames"], Dance>();

/** Null for choreographies without 3D poses: there is no coach to draw and no path to follow. */
export function danceOf(choreo: Choreography): Dance | null {
  if (!MotionTrack.supports(choreo) || !choreo.moves.length) return null;
  const known = ready.get(choreo.frames);
  const scene = sceneOf(choreo);
  if (known) return { ...known, scene };
  const track = new MotionTrack(choreo.frames);
  const firstMs = choreo.moves[0]!.timeMs;
  const lastMs = choreo.moves.at(-1)!.timeMs;
  const path = new HandPath(track, Math.max(0, firstMs - AROUND_MS), lastMs + AROUND_MS);
  const dance = { track, path, scene, firstMs, lastMs };
  ready.set(choreo.frames, dance);
  return dance;
}
