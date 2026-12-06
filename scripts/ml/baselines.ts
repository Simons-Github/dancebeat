/**
 * Non-learned baselines of the scoring benchmark (Etappe 16a). Both return a weighted angle
 * deviation in degrees (lower = better match), null = not judgeable.
 */
import { MOVE_WINDOW_MS } from "../../src/lib/scorer.ts";
import { angleDeviation } from "../../src/lib/scoring.ts";
import type { Angles } from "../../src/lib/types.ts";
import { anglesAt, beatMs, mirrorAngles, type Clip } from "./clips.ts";
import { SAMPLE_MS, playerTime, windowTimes, type Pair } from "./pairs.ts";

/** DTW band: samples may be matched at most this far apart. */
export const DTW_BAND_MS = 200;
/**
 * Cost of a single unjudgeable cell between two otherwise usable samples: the largest deviation,
 * so the path never prefers it.
 */
const MISSING_COST = 180;

const playerAngles = (ref: Clip, player: Clip, pair: Pair, t: number): Angles => {
  const a = anglesAt(player, playerTime(ref, player, pair.offsetMs, t));
  return pair.mirror ? mirrorAngles(a) : a;
};

/** The samples the game would feed the scorer within the move window, in reference time. */
export function moveSamples(ref: Clip, player: Clip, pair: Pair) {
  const t = pair.beat * beatMs(ref);
  const out: { timeMs: number; angles: Angles }[] = [];
  for (let s = t - MOVE_WINDOW_MS + pair.phaseMs; s <= t + MOVE_WINDOW_MS; s += SAMPLE_MS)
    out.push({ timeMs: s, angles: playerAngles(ref, player, pair, s) });
  return { moveMs: t, target: anglesAt(ref, t), samples: out };
}

/** B0, today's scorer: one target pose at the move time, best sample within ±250 ms. */
export function b0Deviation(ref: Clip, player: Clip, pair: Pair): number | null {
  const { target, samples } = moveSamples(ref, player, pair);
  let best: number | null = null;
  for (const s of samples) {
    const dev = angleDeviation(s.angles, target);
    if (dev != null && (best == null || dev < best)) best = dev;
  }
  return best;
}

/**
 * Dynamic time warping over two equally long sequences inside a band: mean cost along the path of
 * least total cost. A sample without any judgeable cell (nobody in the picture) is skipped: no
 * cost and no length. Null when fewer than half of the diagonal cells are judgeable.
 */
export function dtwDeviation(
  target: readonly Angles[],
  player: readonly Angles[],
  band: number,
): number | null {
  const n = target.length;
  if (!n || player.length !== n) return null;
  const cost = target.map((t) => player.map((p) => angleDeviation(p, t)));
  if (cost.filter((row, i) => row[i] != null).length * 2 < n) return null;
  const deadRow = cost.map((row) => row.every((c) => c == null));
  const deadColumn = player.map((_, j) => cost.every((row) => row[j] == null));
  // total and length of the best path into each cell
  const total = cost.map((row) => row.map(() => Infinity));
  const steps = cost.map((row) => row.map(() => 0));
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - band); j <= Math.min(n - 1, i + band); j++) {
      let from = i === 0 && j === 0 ? 0 : Infinity;
      let length = 0;
      // Diagonal first: it wins ties, which keeps paths short.
      for (const [a, b] of [
        [i - 1, j - 1],
        [i - 1, j],
        [i, j - 1],
      ] as const) {
        const v = total[a]?.[b] ?? Infinity;
        if (v < from) {
          from = v;
          length = steps[a]![b]!;
        }
      }
      const skip = deadRow[i]! || deadColumn[j]!;
      total[i]![j] = from + (skip ? 0 : (cost[i]![j] ?? MISSING_COST));
      steps[i]![j] = length + (skip ? 0 : 1);
    }
  }
  const length = steps[n - 1]![n - 1]!;
  return length ? total[n - 1]![n - 1]! / length : null;
}

/**
 * The window a sequence method sees, [t − 750 ms, t + 250 ms] at 10 Hz in reference time: target
 * and player angles. B1 and the model read the same samples.
 */
export function windowAngles(ref: Clip, player: Clip, pair: Pair) {
  const times = windowTimes(pair.beat * beatMs(ref));
  return {
    target: times.map((t) => anglesAt(ref, t)),
    player: times.map((t) => playerAngles(ref, player, pair, t)),
  };
}

/** B1: DTW over the same window the model sees. */
export function b1Deviation(
  ref: Clip,
  player: Clip,
  pair: Pair,
  bandMs: number = DTW_BAND_MS,
): number | null {
  const w = windowAngles(ref, player, pair);
  return dtwDeviation(w.target, w.player, bandMs / SAMPLE_MS);
}

/** Bands B1* is chosen from on the validation pairs (Etappe 16b-v2). */
export const BAND_CHOICES_MS = [0, 100, 200, 300, 400] as const;

export const BASELINES = { B0: b0Deviation, B1: b1Deviation } as const;
export type BaselineName = keyof typeof BASELINES;
