/**
 * Sequence matching of a move: compares the second around the move instead of one pose, so the way
 * into the pose and its timing count. Used for choreographies imported from a video, whose frames
 * are the real motion of the dancer. Generated ones keep the pose rule: their blends between clips
 * were built on the premise that only the held pose is scored. Pure logic.
 */
import { anglesBetween, movementTimes, type AngleSample } from "./movement";
import { angleDeviation, type RatingLimits } from "./scoring";
import type { Angles, Move } from "./types";

/** Samples (100 ms apart) the player may be ahead or behind without cost. */
export const SEQUENCE_BAND = 1;
/**
 * Rating limits in degrees for the mean deviation along the sequence. Set on the validation pairs
 * of the scoring benchmark so that the right choreography, danced by another dancer, gets the same
 * shares of PERFECT to OK as under the pose rule (docs/scoring.md).
 */
export const SEQUENCE_LIMITS: RatingLimits = [24, 37, 50, 60];
/** Fewer grid points than this (start of the song) are no sequence: the pose rule applies. */
const MIN_POINTS = 6;

/**
 * Cost of a single unjudgeable cell between two otherwise usable samples: the largest deviation,
 * so the path never prefers it.
 */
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

/** Per move: does it follow the real motion of a video (imported, or added to one in the editor)? */
export function sequenceMoves(moves: readonly Pick<Move, "iconId">[]): boolean[] {
  const imported = moves.some((m) => m.iconId === "video");
  return moves.map((m) => imported && (m.iconId === "video" || m.iconId === "editor"));
}

/**
 * Deviation of the player's samples from the target on the grid of the move at `moveMs`.
 * `undefined`: the player is known for too little of the window (start of the song, after a
 * seek), judge by pose. `null`: not judgeable, the player was not visible long enough.
 */
export function sequenceDeviation(
  target: readonly Angles[],
  history: readonly AngleSample[],
  moveMs: number,
): number | null | undefined {
  const start = history[0]?.timeMs ?? Infinity;
  const times = movementTimes(moveMs);
  const from = times.findIndex((t) => t >= start - 50);
  if (from < 0 || times.length - from < MIN_POINTS) return undefined;
  return dtwDeviation(
    target.slice(from),
    times.slice(from).map((t) => anglesBetween(history, t)),
    SEQUENCE_BAND,
  );
}
