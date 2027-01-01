/**
 * Feedback on a danced run: how far each joint was from the choreography, per section and overall.
 * No timing feedback: the player is aligned with the reference by one small shift per section, so
 * lateness does not show up as a wrong joint. Pure logic.
 */
import { angleDiff } from "../angle";
import { frameAt } from "../pose";
import type { AngleKey, Angles, Frame } from "../types";

export interface Section {
  startMs: number;
  endMs: number;
}

export interface PlayerSample {
  timeMs: number;
  /** null: nobody in the picture. */
  angles: Angles | null;
}

export interface JointFeedback {
  /** Trimmed mean of the absolute differences. */
  deviationDeg: number;
  /** Median of player minus reference (sign convention of `computeAngles`). */
  signedDeg: number;
  samples: number;
}

export type JointMap = Partial<Record<AngleKey, JointFeedback>>;

export interface SectionFeedback extends Section {
  index: number;
  /** "unknown": the player was visible too little to say anything. */
  status: "ok" | "unknown";
  /** Share of the section's time with a usable player pose, 0..1. */
  coverage: number;
  /** Mean over the joints; null when unknown. */
  deviationDeg: number | null;
  joints: JointMap;
  /** All judged joints, the most unusual deviation first. */
  ranked: AngleKey[];
  /** Joints beyond what two good dancers differ by (subset of `ranked`, same order). */
  focus: AngleKey[];
}

export interface Feedback {
  sections: SectionFeedback[];
  /** Over all known sections, weighted by samples. */
  joints: JointMap;
  ranked: AngleKey[];
  /** Indices of the up to WEAKEST_SECTIONS known sections that differ more than two good
   * dancers usually do, worst first. */
  weakest: number[];
}

/*
 * How much a joint differs when a professional dances the same choreography as another one
 * (AIST++ mocap, genres HO, JB, LH only; `bun scripts/coach/eval-feedback.ts --calibrate`).
 * Per 8-beat section, DEVIATION is the trimmed mean of the absolute differences, BIAS the size of
 * their median (a consistent offset; naturally much smaller, as differences in movement cancel).
 * TYPICAL is the median of those sections. TOLERANCE is the 90th percentile times one common
 * factor, chosen so that 10 % of those good sections have any joint beyond a tolerance.
 */
export const TYPICAL_DEVIATION_DEG: Record<AngleKey, number> = {
  leftShoulder: 19,
  rightShoulder: 18,
  leftElbow: 40,
  rightElbow: 40,
  leftHip: 9,
  rightHip: 10,
  leftKnee: 12,
  rightKnee: 13,
  torsoLean: 4,
};
export const DEVIATION_TOLERANCE_DEG: Record<AngleKey, number> = {
  leftShoulder: 83,
  rightShoulder: 81,
  leftElbow: 119,
  rightElbow: 124,
  leftHip: 38,
  rightHip: 39,
  leftKnee: 60,
  rightKnee: 58,
  torsoLean: 17,
};
export const TYPICAL_BIAS_DEG: Record<AngleKey, number> = {
  leftShoulder: 7,
  rightShoulder: 5,
  leftElbow: 11,
  rightElbow: 11,
  leftHip: 3,
  rightHip: 4,
  leftKnee: 4,
  rightKnee: 4,
  torsoLean: 1,
};
export const BIAS_TOLERANCE_DEG: Record<AngleKey, number> = {
  leftShoulder: 43,
  rightShoulder: 37,
  leftElbow: 72,
  rightElbow: 71,
  leftHip: 20,
  rightHip: 19,
  leftKnee: 19,
  rightKnee: 22,
  torsoLean: 8,
};

/** Largest lead or lag of the player that costs nothing; a quarter second, as a move window. */
export const MAX_SHIFT_MS = 250;
const SHIFT_STEP_MS = 50;
/** Share of the largest differences dropped: single tracker jumps must not decide a joint. */
export const TRIM_SHARE = 0.1;
/** Below this share of visible time a section is "unknown" (as MIN_COVERAGE of the score). */
export const MIN_SECTION_COVERAGE = 0.5;
/** A joint needs this many samples (about one second) to be judged. */
export const MIN_JOINT_SAMPLES = 8;
export const WEAKEST_SECTIONS = 3;
/** Weak spots have a joint at least this unusual: 0 = typical between good dancers, 1 = rare. */
export const WEAK_FROM = 0.5;
/** Coverage is counted in bins of one live sample interval; a sample this close fills a bin. */
const BIN_MS = 100;

interface Pair {
  sample: Angles;
  timeMs: number;
}

function trimmedMean(values: number[]): number {
  values.sort((a, b) => a - b);
  const n = Math.max(1, Math.round(values.length * (1 - TRIM_SHARE)));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i]!;
  return sum / n;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
}

/** Mean over the joints, all equal: the arms differ most between good dancers. */
function meanDeviation(joints: JointMap): number | null {
  const values = Object.values(joints);
  return values.length ? values.reduce((s, j) => s + j.deviationDeg, 0) / values.length : null;
}

const excess = (value: number, typical: number, limit: number) =>
  (value - typical) / (limit - typical);

/** How unusual a joint is for a good dancer: size of the differences plus consistent offset. */
const unusualness = (key: AngleKey, j: JointFeedback) =>
  excess(j.deviationDeg, TYPICAL_DEVIATION_DEG[key], DEVIATION_TOLERANCE_DEG[key]) +
  excess(Math.abs(j.signedDeg), TYPICAL_BIAS_DEG[key], BIAS_TOLERANCE_DEG[key]);

const isNotable = (key: AngleKey, j: JointFeedback) =>
  j.deviationDeg > DEVIATION_TOLERANCE_DEG[key] || Math.abs(j.signedDeg) > BIAS_TOLERANCE_DEG[key];

const rank = (joints: JointMap): AngleKey[] =>
  (Object.keys(joints) as AngleKey[]).sort(
    (a, b) => unusualness(b, joints[b]!) - unusualness(a, joints[a]!),
  );

/** Joint differences of the samples against the reference `shiftMs` earlier. */
function compare(frames: Frame[], pairs: readonly Pair[], shiftMs: number): JointMap {
  const diffs: Partial<Record<AngleKey, number[]>> = {};
  for (const { sample, timeMs } of pairs) {
    const target = frameAt(frames, timeMs - shiftMs)?.angles ?? {};
    for (const key of Object.keys(target) as AngleKey[]) {
      const t = target[key];
      const p = sample[key];
      if (t == null || p == null) continue;
      (diffs[key] ??= []).push(angleDiff(p, t));
    }
  }
  const joints: JointMap = {};
  for (const [key, signed] of Object.entries(diffs) as [AngleKey, number[]][]) {
    if (signed.length < MIN_JOINT_SAMPLES) continue;
    joints[key] = {
      deviationDeg: trimmedMean(signed.map(Math.abs)),
      signedDeg: median(signed),
      samples: signed.length,
    };
  }
  return joints;
}

/** The shift with the smallest weighted deviation, shared by all joints; ties go toward 0. */
function align(frames: Frame[], pairs: readonly Pair[]): JointMap {
  let best = compare(frames, pairs, 0);
  let bestDev = meanDeviation(best) ?? Infinity;
  for (let s = SHIFT_STEP_MS; s <= MAX_SHIFT_MS; s += SHIFT_STEP_MS) {
    for (const shift of [s, -s]) {
      const joints = compare(frames, pairs, shift);
      const dev = meanDeviation(joints) ?? Infinity;
      if (dev < bestDev) [best, bestDev] = [joints, dev];
    }
  }
  return best;
}

/** Share of the reference's joints that the player's pose has. */
function visibleShare(player: Angles, target: Angles): number {
  const keys = Object.keys(target) as AngleKey[];
  return keys.length ? keys.filter((k) => player[k] != null).length / keys.length : 0;
}

function analyzeSection(
  frames: Frame[],
  { startMs, endMs }: Section,
  index: number,
  samples: readonly PlayerSample[],
): SectionFeedback {
  const pairs: Pair[] = [];
  for (const { timeMs, angles } of samples)
    if (angles && timeMs >= startMs && timeMs < endMs) pairs.push({ sample: angles, timeMs });

  const usable = pairs.filter(
    (p) => visibleShare(p.sample, frameAt(frames, p.timeMs)?.angles ?? {}) >= 0.5,
  );
  const bins = Math.max(0, Math.round((endMs - startMs) / BIN_MS));
  let filled = 0;
  for (let i = 0; i < bins; i++) {
    const center = startMs + (i + 0.5) * BIN_MS;
    if (usable.some((p) => Math.abs(p.timeMs - center) <= BIN_MS)) filled++;
  }
  const coverage = bins ? filled / bins : 0;

  const joints = coverage >= MIN_SECTION_COVERAGE ? align(frames, pairs) : {};
  const deviationDeg = meanDeviation(joints);
  const ranked = rank(joints);
  return {
    index,
    startMs,
    endMs,
    status: deviationDeg == null ? "unknown" : "ok",
    coverage,
    deviationDeg,
    joints,
    ranked,
    focus: ranked.filter((k) => isNotable(k, joints[k]!)),
  };
}

function summarize(sections: readonly SectionFeedback[]): JointMap {
  const out: JointMap = {};
  for (const section of sections)
    for (const [key, j] of Object.entries(section.joints) as [AngleKey, JointFeedback][]) {
      const sum = (out[key] ??= { deviationDeg: 0, signedDeg: 0, samples: 0 });
      const samples = sum.samples + j.samples;
      sum.deviationDeg += ((j.deviationDeg - sum.deviationDeg) * j.samples) / samples;
      sum.signedDeg += ((j.signedDeg - sum.signedDeg) * j.samples) / samples;
      sum.samples = samples;
    }
  return out;
}

/** `samples` are the player's poses in game time, about ten per second. */
export function analyzeRun(
  frames: Frame[],
  sections: readonly Section[],
  samples: readonly PlayerSample[],
): Feedback {
  const out = sections.map((s, i) => analyzeSection(frames, s, i, frames.length ? samples : []));
  const joints = summarize(out);
  const weakest = out
    .filter((s) => {
      const top = s.ranked[0];
      const joint = top && s.joints[top];
      return joint ? unusualness(top, joint) > WEAK_FROM : false;
    })
    .sort((a, b) => b.deviationDeg! - a.deviationDeg!)
    .slice(0, WEAKEST_SECTIONS)
    .map((s) => s.index);
  return { sections: out, joints, ranked: rank(joints), weakest };
}
