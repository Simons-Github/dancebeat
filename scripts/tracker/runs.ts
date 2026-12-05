// Loads the tracker runs next to their ground truth (file access of the report).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { aistMusicBpm } from "../../src/lib/aist.ts";
import { computeAngles } from "../../src/lib/pose.ts";
import type { Landmark } from "../../src/lib/types.ts";
import { groundTruthLandmarks } from "./camera.ts";
import {
  CLIPS,
  VIDEO_FPS,
  loadCamera,
  loadJoints,
  runsDir,
  type BenchClip,
  type View,
} from "./data.ts";
import { DEGRADATIONS } from "./degrade.ts";
import type { JobResult } from "./jobs.ts";
import { truthSeries, type TimedAngles } from "./metrics.ts";

type Window = { x: number; y: number; width: number; height: number };
const WHOLE: Window = { x: 0, y: 0, width: 1, height: 1 };

/**
 * Mocap of `clip` as the camera of `seenBy` shows it, cut to `window`. Joints outside the cut
 * count as not visible.
 */
export function truthFor(clip: string, view: View, seenBy = clip, window: Window = WHOLE) {
  const camera = loadCamera(seenBy, view);
  const aspect = (camera.size[0] * window.width) / (camera.size[1] * window.height);
  const frames = loadJoints(clip).map((joints) =>
    groundTruthLandmarks(camera, joints).map(([x, y, v = 0]): Landmark => {
      const cx = (x - window.x) / window.width;
      const cy = (y - window.y) / window.height;
      const inside = cx >= 0 && cx <= 1 && cy >= 0 && cy <= 1;
      return [cx, cy, inside ? v : 0];
    }),
  );
  return { frames, aspect, series: truthSeries(frames, aspect, VIDEO_FPS) };
}

export function readRun(name: string): JobResult | null {
  const file = path.join(runsDir, `${name}.track.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as JobResult) : null;
}

export const trackerSeries = (run: JobResult): TimedAngles[] =>
  run.track.samples.map((s) => ({
    timeMs: s.timeMs,
    angles: s.poses[0] ? computeAngles(s.poses[0], { aspect: run.track.aspect }) : null,
  }));

export const windowOf = (degradation: string | null): Window =>
  degradation ? DEGRADATIONS[degradation]!.window : WHOLE;

/** The same choreography danced by the dancer of the other split (same genre, music, choreo). */
export function otherDancer(clip: BenchClip, ch: string): string {
  const other = CLIPS.find((c) => c.genre === clip.genre && c.split !== clip.split);
  if (!other) throw new Error(`No other dancer for ${clip.clip}`);
  const dancer = /_(d\d{2})_/.exec(other.clip)![1]!;
  return clip.clip.replace(/_d\d{2}_/, `_${dancer}_`).replace(/_ch\d{2}$/, `_${ch}`);
}

export const CHOREOS = ["ch01", "ch02", "ch03", "ch04"] as const;
export const choreoOf = (clip: string) => clip.slice(-4);
export function bpmOf(clip: string): number {
  const bpm = aistMusicBpm(/_(m[A-Z]{2}\d)_/.exec(clip)?.[1] ?? "");
  if (!bpm) throw new Error(`No tempo for ${clip}`);
  return bpm;
}
