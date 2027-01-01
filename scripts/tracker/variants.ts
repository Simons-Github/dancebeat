// Scoring variants compared on the tracker runs: today's rule (best single pose against the pose
// at the move) and sequence matching (dynamic time warping over the second before the move).
import { frameAt } from "../../src/lib/pose.ts";
import { MOVE_WINDOW_MS } from "../../src/lib/scorer.ts";
import { accuracyPoints } from "../../src/lib/scoring.ts";
import { dtwDeviation } from "../../src/lib/sequence.ts";
import type { Angles } from "../../src/lib/types.ts";
import { anglesBetween, movementTimes } from "../../src/lib/movement.ts";
import { auc, similarity, type ScoredRow } from "../ml/metrics.ts";
import { liveSamples, moveDeviations, referenceChoreo, type TimedAngles } from "./metrics.ts";
import type { Take } from "./summary.ts";

export type Method = (truth: TimedAngles[], take: Take, shiftMs: number) => (number | null)[];

const prepare = (take: Take, shiftMs: number) =>
  liveSamples(take.player).map((s) => ({ ...s, timeMs: s.timeMs + shiftMs }));

const endOf = (take: Take) => take.player.at(-1)?.timeMs ?? 0;

export const single: Method = (truth, take, shiftMs) =>
  moveDeviations(referenceChoreo(truth, take.bpm, endOf(take)), prepare(take, shiftMs));

/** Sequence matching (candidate 1, rejected on the test dancers; docs/benchmark). */
export const sequence =
  (bandSteps: number): Method =>
  (truth, take, shiftMs) => {
    const ref = referenceChoreo(truth, take.bpm, endOf(take));
    const player = prepare(take, shiftMs);
    return ref.moves.map((m) => {
      const times = movementTimes(m.timeMs).filter((t) => t >= (player[0]?.timeMs ?? 0) - 50);
      return dtwDeviation(
        times.map((t): Angles => frameAt(ref.frames, t)?.angles ?? {}),
        times.map((t) => anglesBetween(player, t)),
        bandSteps,
      );
    });
  };

export interface Rule {
  method: Method;
  /** Rating limits in degrees: PERFECT, SUPER, GOOD, OK. */
  limits: readonly [number, number, number, number];
}
export const TODAY: Rule = { method: single, limits: [15, 30, 45, 60] };
export const CANDIDATE: Rule = { method: sequence(1), limits: [25, 34, 44, 55] };

/** Players who never move: arms hanging, legs straight. */
export const standStill = (takes: readonly Take[]): Take[] =>
  takes.map((t) => ({
    ...t,
    player: t.player.map(({ timeMs }) => ({ timeMs, angles: STANDING })),
  }));
const STANDING: Angles = {
  leftShoulder: 10,
  rightShoulder: 10,
  leftElbow: 0,
  rightElbow: 0,
  leftHip: 5,
  rightHip: 5,
  leftKnee: 0,
  rightKnee: 0,
  torsoLean: 0,
};

export interface VariantResult {
  /** AUC against the other choreographies of the genre. */
  aucChoreo: number;
  /** AUC against the own reference half a beat late. */
  aucTiming: number;
  /** Accuracy ratio (what the stars are made of) at this tolerance. */
  own: number;
  right: number;
  wrong: number;
}

const LIMITED = ["PERFECT", "SUPER", "GOOD", "OK"] as const;

function ratio(deviations: readonly (number | null)[], limits: Rule["limits"]) {
  const points = deviations.map((d) => {
    const i = d == null ? -1 : limits.findIndex((limit) => d < limit);
    return accuracyPoints(LIMITED[i] ?? "X", false);
  });
  return points.reduce((a, b) => a + b, 0) / (points.length * accuracyPoints("PERFECT", false));
}

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export function evaluate(takes: readonly Take[], { method, limits }: Rule): VariantResult {
  const choreo: ScoredRow[] = [];
  const timing: ScoredRow[] = [];
  const own: number[] = [];
  const right: number[] = [];
  const wrong: number[] = [];
  for (const take of takes) {
    const row = (positive: boolean, d: number | null): ScoredRow => ({
      run: take.genre,
      cls: take.clip,
      positive,
      score: similarity(d),
    });
    own.push(ratio(method(take.own, take, 0), limits));
    for (const [ch, truth] of Object.entries(take.others)) {
      const deviations = method(truth, take, 0);
      const isRight = ch === take.choreo;
      choreo.push(...deviations.map((d) => row(isRight, d)));
      (isRight ? right : wrong).push(ratio(deviations, limits));
      if (!isRight) continue;
      timing.push(...deviations.map((d) => row(true, d)));
      timing.push(...method(truth, take, 30_000 / take.bpm).map((d) => row(false, d)));
    }
  }
  const perGenre = (rows: ScoredRow[]) =>
    mean(
      [...new Set(rows.map((r) => r.run))].flatMap(
        (g) => auc(rows.filter((r) => r.run === g)) ?? [],
      ),
    );
  return {
    aucChoreo: perGenre(choreo),
    aucTiming: perGenre(timing),
    own: mean(own),
    right: mean(right),
    wrong: mean(wrong),
  };
}
