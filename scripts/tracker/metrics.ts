// What the tracker bench measures: angle errors of the tracker against the mocap, and what the
// game's own Scorer makes of both. Pure logic.
import { angleDiff, computeAngles, frameAt } from "../../src/lib/pose.ts";
import {
  MOVE_WINDOW_MS,
  Scorer,
  type ScorerOptions,
  type ScoreSnapshot,
} from "../../src/lib/scorer.ts";
import { angleDeviation } from "../../src/lib/scoring.ts";
import type { AngleKey, Angles, Frame, Landmark, Move } from "../../src/lib/types.ts";
import { ANGLE_ORDER } from "../ml/features.ts";

export interface TimedAngles {
  timeMs: number;
  /** null: no person found. */
  angles: Angles | null;
}

/** Mocap angles of every video frame, with the aspect of the image they were projected into. */
export const truthSeries = (
  frames: readonly Landmark[][],
  aspect: number,
  fps: number,
): TimedAngles[] =>
  frames.map((lm, i) => ({ timeMs: (i * 1000) / fps, angles: computeAngles(lm, { aspect }) }));

/** The mocap angles shown in the video frame at `timeMs`, null past the end of the mocap. */
export const truthAt = (truth: readonly TimedAngles[], timeMs: number, fps: number) =>
  truth[Math.round((timeMs * fps) / 1000)]?.angles ?? null;

export interface JointError {
  /** Absolute errors in degrees of the samples where both sides have the angle. */
  abs: number[];
  signed: number[];
  /** Samples where the mocap has the angle and the tracker does not. */
  missing: number;
  total: number;
}

export type JointErrors = Record<string, JointError>;

export const emptyErrors = (): JointErrors =>
  Object.fromEntries(ANGLE_ORDER.map((k) => [k, { abs: [], signed: [], missing: 0, total: 0 }]));

export function addErrors(
  into: JointErrors,
  player: readonly TimedAngles[],
  truth: readonly TimedAngles[],
  fps: number,
) {
  for (const { timeMs, angles } of player) {
    const expected = truthAt(truth, timeMs, fps);
    if (!expected) continue;
    for (const key of ANGLE_ORDER) {
      const t = expected[key];
      if (t == null) continue;
      const joint = into[key]!;
      joint.total++;
      const p = angles?.[key];
      if (p == null) {
        joint.missing++;
        continue;
      }
      const d = angleDiff(p, t);
      joint.signed.push(d);
      joint.abs.push(Math.abs(d));
    }
  }
}

export function quantile(values: readonly number[], q: number): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low]! + (sorted[Math.ceil(at)]! - sorted[low]!) * (at - low);
}

/** The samples the live game scores: a new camera frame at least `everyMs` after the last one. */
export function liveSamples(series: readonly TimedAngles[], everyMs = 100): TimedAngles[] {
  const out: TimedAngles[] = [];
  let last = -Infinity;
  for (const s of series) {
    if (s.timeMs - last < everyMs) continue;
    out.push(s);
    last = s.timeMs;
  }
  return out;
}

export interface Reference {
  moves: Move[];
  frames: Frame[];
}

/**
 * A choreography with a move on every beat, targets from `truth`. AIST clip time 0 lies on the
 * beat grid. Moves whose window does not fit into both clips are left out.
 */
export function referenceChoreo(
  truth: readonly TimedAngles[],
  bpm: number,
  playerEndMs: number,
): Reference {
  const frames = truth.map((s): Frame => ({
    timeMs: s.timeMs,
    landmarks: [],
    angles: s.angles ?? {},
  }));
  const endMs = Math.min(frames.at(-1)?.timeMs ?? 0, playerEndMs);
  const beat = 60_000 / bpm;
  const moves: Move[] = [];
  for (let n = 1; n * beat + MOVE_WINDOW_MS <= endMs; n++)
    moves.push({ timeMs: n * beat, label: "", iconId: "", gold: false });
  return { moves, frames };
}

/** Best deviation per move, from the samples inside its window (as the Scorer picks it). */
export function moveDeviations(ref: Reference, samples: readonly TimedAngles[]): (number | null)[] {
  return ref.moves.map((m) => {
    const target = frameAt(ref.frames, m.timeMs)?.angles ?? {};
    let best: number | null = null;
    for (const s of samples) {
      if (!s.angles || Math.abs(s.timeMs - m.timeMs) > MOVE_WINDOW_MS) continue;
      const d = angleDeviation(s.angles, target);
      if (d != null && (best == null || d < best)) best = d;
    }
    return best;
  });
}

/** The game's own Scorer over the samples; without options it rates by pose alone. */
export function playThrough(
  ref: Reference,
  samples: readonly TimedAngles[],
  options: ScorerOptions = {},
): ScoreSnapshot {
  const scorer = new Scorer(ref, "normal", options);
  for (const s of samples) scorer.sample(s.timeMs, s.angles);
  scorer.sample((ref.moves.at(-1)?.timeMs ?? 0) + 10 * MOVE_WINDOW_MS, null);
  return scorer.snapshot();
}

export const JOINTS: readonly AngleKey[] = ANGLE_ORDER;
