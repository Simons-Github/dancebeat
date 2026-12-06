/**
 * The movement check of a move: did the player move at all where the choreography moves? The pose
 * comparison alone cannot tell, so somebody standing still collected a good part of the points
 * (docs/benchmark). Compares how far the joint angles travel in the second before the move.
 * Pure logic.
 */
import { angleDiff, lerpAngle } from "./angle";
import type { AngleKey, Angles } from "./types";

/** Looked at: [move − PAST, move + FUTURE] on a grid of STEP ms. */
export const MOVEMENT_PAST_MS = 750;
export const MOVEMENT_FUTURE_MS = 250;
const STEP_MS = 100;
/** The check applies only where the choreography's joints travel at least this far (degrees). */
export const MIN_TARGET_TRAVEL_DEG = 20;
/** Share of the target's travel below which the player counts as standing still. */
export const STILL_SHARE = 0.05;
/** Grid points a joint needs on both sides to be compared. */
const MIN_POINTS = 6;
/** Two samples further apart than this are not interpolated across. */
const MAX_GAP_MS = 250;
/** A grid time without samples on both sides takes a sample this close to it. */
const NEAR_MS = 60;

export interface AngleSample {
  timeMs: number;
  /** null: nobody in the picture. */
  angles: Angles | null;
}

export const movementTimes = (moveMs: number): number[] => {
  const out: number[] = [];
  for (let t = moveMs - MOVEMENT_PAST_MS; t <= moveMs + MOVEMENT_FUTURE_MS; t += STEP_MS)
    out.push(t);
  return out;
};

/** The angles at `t` from samples sorted by time; empty where nothing is known. */
export function anglesBetween(samples: readonly AngleSample[], t: number): Angles {
  let after = 0;
  while (after < samples.length && samples[after]!.timeMs < t) after++;
  const a = samples[after - 1];
  const b = samples[after];
  if (a?.angles && b?.angles && b.timeMs - a.timeMs <= MAX_GAP_MS) {
    const k = (t - a.timeMs) / (b.timeMs - a.timeMs || 1);
    const out: Angles = {};
    for (const [key, from] of Object.entries(a.angles) as [AngleKey, number][]) {
      const to = b.angles[key];
      if (to != null) out[key] = lerpAngle(from, to, k);
    }
    return out;
  }
  const near = [a, b]
    .filter((s): s is AngleSample => !!s && Math.abs(s.timeMs - t) <= NEAR_MS)
    .sort((x, y) => Math.abs(x.timeMs - t) - Math.abs(y.timeMs - t))[0];
  return near?.angles ?? {};
}

/** How far one joint travels: its range without the most extreme value at each end. */
function travel(values: readonly number[]): number {
  const relative = values.map((v) => angleDiff(v, values[0]!)).sort((a, b) => a - b);
  return relative[relative.length - 2]! - relative[1]!;
}

/**
 * Mean travel of the player's joints as a share of the target's, over the joints both show often
 * enough. Null where the target hardly moves or too little is visible: then there is nothing to
 * check.
 */
export function movementShare(target: readonly Angles[], player: readonly Angles[]): number | null {
  let wanted = 0;
  let done = 0;
  let joints = 0;
  for (const key of Object.keys(target[0] ?? {}) as AngleKey[]) {
    if (key === "torsoLean") continue;
    const pairs = target.flatMap((t, i) => {
      const a = t[key];
      const b = player[i]?.[key];
      return a != null && b != null ? [[a, b] as const] : [];
    });
    if (pairs.length < MIN_POINTS) continue;
    wanted += travel(pairs.map((p) => p[0]));
    done += travel(pairs.map((p) => p[1]));
    joints++;
  }
  if (!joints || wanted / joints < MIN_TARGET_TRAVEL_DEG) return null;
  return done / wanted;
}
