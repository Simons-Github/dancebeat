/**
 * Noise of real MediaPipe tracks against mocap, to size the augmentation of the training
 * (Etappe 16b). Only summary numbers leave this module. Pure logic.
 */
import { angleDiff } from "../../src/lib/pose.ts";
import type { AngleKey } from "../../src/lib/types.ts";
import type { Clip } from "./clips.ts";
import { ANGLE_ORDER } from "./features.ts";

/** Median |second difference| of white noise with standard deviation 1: 0.6745 · √6. */
const MEDIAN_SECOND_DIFF = 0.6745 * Math.sqrt(6);

export interface JointStats {
  /** Median |second difference| of the angle between neighbouring samples, in degrees. */
  secondDiff: number;
  /** Share of samples with a pose in which the angle is missing. */
  missing: number;
}

export interface TrackStats {
  /** Share of samples without any angle. */
  empty: number;
  joints: Record<string, JointStats>;
}

export function trackStats(clips: readonly Pick<Clip, "frames">[]): TrackStats {
  const diffs = new Map<AngleKey, number[]>(ANGLE_ORDER.map((k) => [k, []]));
  const missing = new Map<AngleKey, number>();
  let samples = 0;
  let posed = 0;
  for (const { frames } of clips) {
    frames.forEach((f, i) => {
      samples++;
      if (!Object.keys(f.angles).length) return;
      posed++;
      for (const k of ANGLE_ORDER) {
        const b = f.angles[k];
        if (b == null) {
          missing.set(k, (missing.get(k) ?? 0) + 1);
          continue;
        }
        const a = frames[i - 1]?.angles[k];
        const c = frames[i + 1]?.angles[k];
        if (a != null && c != null) diffs.get(k)!.push(Math.abs(angleDiff(c, b) - angleDiff(b, a)));
      }
    });
  }
  const median = (v: number[]) => (v.length ? v.sort((x, y) => x - y)[v.length >> 1]! : 0);
  return {
    empty: samples ? (samples - posed) / samples : 0,
    joints: Object.fromEntries(
      ANGLE_ORDER.map((k) => [
        k,
        { secondDiff: median(diffs.get(k)!), missing: posed ? (missing.get(k) ?? 0) / posed : 0 },
      ]),
    ),
  };
}

/** White noise (degrees) that explains the extra jitter of `real` over `mocap`. */
export const excessNoiseDeg = (real: number, mocap: number) =>
  Math.sqrt(Math.max(0, real * real - mocap * mocap)) / MEDIAN_SECOND_DIFF;
