/**
 * Sequence matching of a move: the player's angles over the second before the move are compared
 * with the target's, with dynamic time warping inside a small band. Compared with a single pose it
 * tells much better whether the movement was danced, not only a similar pose (docs/benchmark).
 * Pure logic.
 */
import { lerpAngle } from "./angle";
import { angleDeviation } from "./scoring";
import type { AngleKey, Angles } from "./types";

/** Compared window: [move − PAST, move + FUTURE] on a grid of STEP ms. */
export const SEQUENCE_PAST_MS = 750;
export const SEQUENCE_FUTURE_MS = 250;
export const SEQUENCE_STEP_MS = 100;
/** Time warping allowed between target and player, in grid steps. */
export const SEQUENCE_BAND_STEPS = 1;
/** Two samples further apart than this are not interpolated across. */
const MAX_GAP_MS = 250;
/** A grid time without samples on both sides takes a sample this close to it. */
const NEAR_MS = 60;

export interface AngleSample {
  timeMs: number;
  /** null: nobody in the picture. */
  angles: Angles | null;
}

export const sequenceTimes = (moveMs: number): number[] => {
  const out: number[] = [];
  for (let t = moveMs - SEQUENCE_PAST_MS; t <= moveMs + SEQUENCE_FUTURE_MS; t += SEQUENCE_STEP_MS)
    out.push(t);
  return out;
};

/** The player's angles at `t` from samples sorted by time; empty where nothing is known. */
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

/** Cost of a single unjudgeable cell: the largest deviation, so the path never prefers it. */
const MISSING_COST = 180;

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
