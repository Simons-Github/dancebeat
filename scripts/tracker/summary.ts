// Turns the runs of all clips into the numbers of the report. Pure logic.
import { seededRandom } from "../../src/lib/random.ts";
import type { Rating } from "../../src/lib/types.ts";
import { auc, similarity, type ScoredRow } from "../ml/metrics.ts";
import {
  JOINTS,
  addErrors,
  emptyErrors,
  liveSamples,
  moveDeviations,
  playThrough,
  quantile,
  referenceChoreo,
  type TimedAngles,
} from "./metrics.ts";

export interface Take {
  /** The clip, also the bootstrap unit. */
  clip: string;
  genre: string;
  bpm: number;
  fps: number;
  /** What the tracker saw, every analyzed frame. */
  player: TimedAngles[];
  /** Mocap of the same performance as this camera sees it. */
  own: TimedAngles[];
  /** Mocap of another dancer, per choreography of the genre. */
  others: Record<string, TimedAngles[]>;
  choreo: string;
}

const RATINGS: readonly Rating[] = ["PERFECT", "SUPER", "GOOD", "OK", "X"];

export interface Verdicts {
  moves: number;
  share: Record<Rating, number>;
  /** Mean accuracy ratio (what the stars are made of) and mean stars per clip. */
  ratio: number;
  stars: number;
}

function verdicts(takes: readonly Take[], target: (t: Take) => TimedAngles[]): Verdicts {
  const counts: Record<Rating, number> = { PERFECT: 0, SUPER: 0, GOOD: 0, OK: 0, X: 0 };
  let moves = 0;
  let ratio = 0;
  let stars = 0;
  for (const take of takes) {
    const end = take.player.at(-1)?.timeMs ?? 0;
    const result = playThrough(
      referenceChoreo(target(take), take.bpm, end),
      liveSamples(take.player),
    );
    for (const r of RATINGS) counts[r] += result.counts[r];
    moves += result.judged;
    ratio += result.ratio;
    stars += result.stars;
  }
  const share = Object.fromEntries(RATINGS.map((r) => [r, counts[r] / moves])) as Verdicts["share"];
  return { moves, share, ratio: ratio / takes.length, stars: stars / takes.length };
}

/**
 * Rows "this take against a reference of its genre": positive when the reference (danced by
 * another dancer) is the choreography of the take.
 */
function rows(takes: readonly Take[]): ScoredRow[] {
  const out: ScoredRow[] = [];
  for (const take of takes) {
    const samples = liveSamples(take.player);
    const end = take.player.at(-1)?.timeMs ?? 0;
    for (const [choreo, truth] of Object.entries(take.others)) {
      const deviations = moveDeviations(referenceChoreo(truth, take.bpm, end), samples);
      for (const d of deviations)
        out.push({
          run: take.genre,
          cls: take.clip,
          positive: choreo === take.choreo,
          score: similarity(d),
        });
    }
  }
  return out;
}

/** AUC per genre, averaged: how well a move score tells the right choreography from a wrong one. */
function meanAuc(all: readonly ScoredRow[]): number {
  const genres = [...new Set(all.map((r) => r.run))];
  const values = genres.flatMap((g) => auc(all.filter((r) => r.run === g)) ?? []);
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export interface Interval {
  value: number;
  low: number;
  high: number;
}

/** 95 % percentile interval of `stat` over clips drawn with replacement within each genre. */
export function bootstrap(
  takes: readonly Take[],
  stat: (sample: readonly Take[]) => number,
  iterations: number,
): Interval {
  const random = seededRandom(1);
  const genres = [...new Set(takes.map((t) => t.genre))];
  const values: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const sample = genres.flatMap((g) => {
      const own = takes.filter((t) => t.genre === g);
      return own.map(() => own[Math.floor(random() * own.length)]!);
    });
    values.push(stat(sample));
  }
  return { value: stat(takes), low: quantile(values, 0.025), high: quantile(values, 0.975) };
}

export const ratioAgainstOwn = (takes: readonly Take[]) => verdicts(takes, (t) => t.own).ratio;
export const ratioAgainstOther = (takes: readonly Take[]) =>
  verdicts(takes, (t) => t.others[t.choreo]!).ratio;
export const choreoAuc = (takes: readonly Take[]) => meanAuc(rows(takes));
/** The same with the mocap of the take as the player: what a perfect tracker would reach. */
export const asMocap = (takes: readonly Take[]): Take[] =>
  takes.map((t) => ({ ...t, player: atTimes(t) }));
const atTimes = (t: Take) =>
  t.player.flatMap(({ timeMs }) => {
    const frame = t.own[Math.round((timeMs * t.fps) / 1000)];
    return frame ? [{ timeMs, angles: frame.angles }] : [];
  });

export interface JointSummary {
  median: number;
  p90: number;
  bias: number;
  missing: number;
}

export interface Summary {
  clips: number;
  joints: Record<string, JointSummary>;
  /** Pooled over all joints. */
  median: number;
  p90: number;
  missing: number;
  own: Verdicts;
  otherDancer: Verdicts;
  wrongChoreoRatio: number;
  auc: number;
}

export function summarize(takes: readonly Take[]): Summary {
  const errors = emptyErrors();
  for (const t of takes) addErrors(errors, t.player, t.own, t.fps);
  const all = JOINTS.flatMap((k) => errors[k]!.abs);
  const total = JOINTS.reduce((s, k) => s + errors[k]!.total, 0);
  const missing = JOINTS.reduce((s, k) => s + errors[k]!.missing, 0);
  const joints = Object.fromEntries(
    JOINTS.map((k) => {
      const e = errors[k]!;
      return [
        k,
        {
          median: quantile(e.abs, 0.5),
          p90: quantile(e.abs, 0.9),
          bias: quantile(e.signed, 0.5),
          missing: e.missing / e.total,
        },
      ];
    }),
  );
  const wrong = takes.flatMap((t) =>
    Object.keys(t.others)
      .filter((ch) => ch !== t.choreo)
      .map((ch) => verdicts([t], () => t.others[ch]!).ratio),
  );
  return {
    clips: takes.length,
    joints,
    median: quantile(all, 0.5),
    p90: quantile(all, 0.9),
    missing: missing / total,
    own: verdicts(takes, (t) => t.own),
    otherDancer: verdicts(takes, (t) => t.others[t.choreo]!),
    wrongChoreoRatio: wrong.reduce((a, b) => a + b, 0) / wrong.length,
    auc: choreoAuc(takes),
  };
}
