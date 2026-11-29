/**
 * Alignment check of the scoring benchmark (Etappe 16a, step 2): is beat n of one dancer the same
 * movement as beat n of another? Works on whole basic-dance clips, 4 samples per beat.
 */
import { angleDiff } from "../../src/lib/pose.ts";
import { angleDeviation } from "../../src/lib/scoring.ts";
import type { AngleKey, Angles } from "../../src/lib/types.ts";
import { anglesAt, beatMs, mirrorAngles, type Clip } from "./clips.ts";
import { auc, similarity, type ScoredRow } from "./metrics.ts";

const PER_BEAT = 4;
/** Offsets searched per clip: ±4 beats in quarter beats. */
const MAX_SHIFT = 4 * PER_BEAT;
const ARMS: readonly AngleKey[] = ["leftElbow", "rightElbow", "leftShoulder", "rightShoulder"];
const LEGS: readonly AngleKey[] = ["leftHip", "rightHip", "leftKnee", "rightKnee"];

export interface BeatClip {
  genre: string;
  dancer: string;
  music: string;
  ch: string;
  beats: number;
  seq: Angles[];
}

export function beatClip(clip: Clip): BeatClip {
  const step = beatMs(clip) / PER_BEAT;
  const seq: Angles[] = [];
  for (let i = 0; i * step <= clip.durationMs; i++) seq.push(anglesAt(clip, i * step));
  return {
    genre: clip.genre,
    dancer: clip.dancer,
    music: clip.music,
    ch: clip.ch,
    beats: Math.round(clip.durationMs / beatMs(clip)),
    seq,
  };
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1]! : NaN;
};

/** Mean weighted deviation of player sample i + `shift` against reference sample i. */
function distance(
  ref: readonly Angles[],
  player: readonly Angles[],
  shift = 0,
  from = 0,
  to = ref.length,
): number | null {
  let sum = 0;
  let n = 0;
  for (let i = Math.max(from, -shift); i < Math.min(to, ref.length); i++) {
    const p = player[i + shift];
    const dev = p ? angleDeviation(p, ref[i]!) : null;
    if (dev != null) {
      sum += dev;
      n++;
    }
  }
  return n ? sum / n : null;
}

/** Unweighted mean difference over one limb group (`angleDeviation` needs an arm). */
function limbDistance(
  ref: readonly Angles[],
  player: readonly Angles[],
  shift: number,
  keys: readonly AngleKey[],
): number | null {
  let sum = 0;
  let n = 0;
  for (let i = Math.max(0, -shift); i < ref.length; i++) {
    const p = player[i + shift];
    if (!p) continue;
    for (const k of keys) {
      const a = ref[i]![k];
      const b = p[k];
      if (a == null || b == null) continue;
      sum += Math.abs(angleDiff(b, a));
      n++;
    }
  }
  return n ? sum / n : null;
}

/**
 * One time offset per clip, fitted on one limb group against all other clips of its class
 * (three passes, starting at 0). Uses the class labels, so it is a diagnostic only.
 */
function fitOffsets(clips: readonly BeatClip[], keys: readonly AngleKey[]): number[] {
  const offsets = clips.map(() => 0);
  const classes = new Map<string, number[]>();
  clips.forEach((c, i) => {
    const key = `${c.genre}-${c.ch}`;
    classes.set(key, [...(classes.get(key) ?? []), i]);
  });
  for (const ids of classes.values()) {
    for (let pass = 0; pass < 3; pass++) {
      for (const i of ids) {
        let best = { shift: 0, value: Infinity };
        for (let s = -MAX_SHIFT; s <= MAX_SHIFT; s++) {
          let sum = 0;
          let n = 0;
          for (const j of ids) {
            if (j === i) continue;
            const v = limbDistance(clips[j]!.seq, clips[i]!.seq, s - offsets[j]!, keys);
            if (v != null) {
              sum += v;
              n++;
            }
          }
          const value = sum / n;
          // Prefer no offset on ties.
          if (value < best.value || (s === 0 && value === best.value)) best = { shift: s, value };
        }
        offsets[i] = best.shift;
      }
    }
  }
  return offsets;
}

const aucOf = (positives: number[], negatives: number[]) => {
  const row =
    (positive: boolean) =>
    (v: number): ScoredRow => ({
      run: "0-0",
      cls: "",
      positive,
      score: similarity(v),
    });
  return auc([...positives.map(row(true)), ...negatives.map(row(false))]) ?? NaN;
};

export interface AlignmentReport {
  clips: number;
  /** Clip lengths in beats with their count. */
  lengths: Record<string, number>;
  /** Median whole-clip deviation in degrees. */
  medians: {
    sameDancerSameCh: number;
    otherDancerSameCh: number;
    otherDancerOtherCh: number;
    sameDancerOtherCh: number;
  };
  /** AUC same against other choreography between dancers, by music tempo. */
  aucSameMusic: number;
  aucOtherMusic: number;
  /** Share of dancer pairs (same / other ch) where mirroring helps by more than 3°. */
  mirrorHelps: { sameCh: number; otherCh: number };
  /** Median deviation of a clip against itself shifted by n beats. */
  selfSimilarity: Record<string, number>;
  /** Offsets fitted on one limb group, AUC measured on the other. */
  offsetCheck: { limbs: "arms" | "legs"; unshifted: number; shiftedByOther: number }[];
  /** Share of clips whose arm and leg offsets agree within a quarter beat, among arm ≠ 0. */
  offsetAgreement: number;
}

/** `clips` must be basic-dance clips. */
export function alignmentReport(clips: readonly BeatClip[]): AlignmentReport {
  const lengths: Record<string, number> = {};
  for (const c of clips) lengths[c.beats] = (lengths[c.beats] ?? 0) + 1;

  const groups = new Map<string, number[]>();
  const add = (key: string, v: number) => {
    const list = groups.get(key);
    if (list) list.push(v);
    else groups.set(key, [v]);
  };
  const mirror = { sameCh: [0, 0], otherCh: [0, 0] };
  for (let i = 0; i < clips.length; i++) {
    for (let j = i + 1; j < clips.length; j++) {
      const a = clips[i]!;
      const b = clips[j]!;
      if (a.genre !== b.genre) continue;
      const v = distance(a.seq, b.seq);
      if (v == null) continue;
      const dancer = a.dancer === b.dancer ? "sameDancer" : "otherDancer";
      const ch = a.ch === b.ch ? "sameCh" : "otherCh";
      // Within a dancer only other music counts: same dancer, ch and music is one clip.
      add(`${dancer} ${ch}`, v);
      if (dancer === "sameDancer") continue;
      add(`${ch} ${a.music === b.music ? "sameMusic" : "otherMusic"}`, v);
      const m = distance(a.seq, b.seq.map(mirrorAngles));
      if (m == null) continue;
      mirror[ch][0]! += m < v - 3 ? 1 : 0;
      mirror[ch][1]! += 1;
    }
  }
  const g = (key: string) => groups.get(key) ?? [];

  const selfSimilarity: Record<string, number> = {};
  for (const beats of [0.5, 1, 2, 4, 8]) {
    selfSimilarity[beats] = median(
      clips.flatMap(
        (c) =>
          distance(c.seq, c.seq, beats * PER_BEAT, 4 * PER_BEAT, 8 * PER_BEAT) ?? ([] as number[]),
      ),
    );
  }

  const offsets = { arms: fitOffsets(clips, ARMS), legs: fitOffsets(clips, LEGS) };
  const limbAuc = (keys: readonly AngleKey[], shift: readonly number[] | null) => {
    const pos: number[] = [];
    const neg: number[] = [];
    for (let i = 0; i < clips.length; i++) {
      for (let j = i + 1; j < clips.length; j++) {
        const a = clips[i]!;
        const b = clips[j]!;
        if (a.genre !== b.genre || a.dancer === b.dancer) continue;
        const v = limbDistance(a.seq, b.seq, shift ? shift[j]! - shift[i]! : 0, keys);
        if (v != null) (a.ch === b.ch ? pos : neg).push(v);
      }
    }
    return aucOf(pos, neg);
  };
  const moved = offsets.arms.map((s, i) => [s, offsets.legs[i]!] as const).filter(([a]) => a !== 0);

  return {
    clips: clips.length,
    lengths,
    medians: {
      sameDancerSameCh: median(g("sameDancer sameCh")),
      otherDancerSameCh: median(g("otherDancer sameCh")),
      otherDancerOtherCh: median(g("otherDancer otherCh")),
      sameDancerOtherCh: median(g("sameDancer otherCh")),
    },
    aucSameMusic: aucOf(g("sameCh sameMusic"), g("otherCh sameMusic")),
    aucOtherMusic: aucOf(g("sameCh otherMusic"), g("otherCh otherMusic")),
    mirrorHelps: {
      sameCh: mirror.sameCh[0]! / mirror.sameCh[1]!,
      otherCh: mirror.otherCh[0]! / mirror.otherCh[1]!,
    },
    selfSimilarity,
    offsetCheck: [
      {
        limbs: "arms",
        unshifted: limbAuc(ARMS, null),
        shiftedByOther: limbAuc(ARMS, offsets.legs),
      },
      {
        limbs: "legs",
        unshifted: limbAuc(LEGS, null),
        shiftedByOther: limbAuc(LEGS, offsets.arms),
      },
    ],
    offsetAgreement: moved.filter(([a, b]) => Math.abs(a - b) <= 1).length / (moved.length || 1),
  };
}

/** Thresholds of the data gate for new genres (Etappe 16b-v2), fixed before converting them. */
export const GATE = { beats: 16, warningShare: 0.05, emptyShare: 0.02, labelGapDeg: 10 } as const;

export interface GenreGate {
  genre: string;
  basicClips: number;
  freestyleClips: number;
  dancers: number;
  /** Share of basic clips that are exactly `GATE.beats` beats long. */
  fullLength: number;
  /** Share of samples without any angle. */
  empty: number;
  /** Median whole-clip deviation of one dancer: same and other choreography. */
  sameCh: number;
  otherCh: number;
  passed: boolean;
}

/**
 * Structural checks of one genre: clip lengths, missing poses, and whether the choreography
 * number labels the movement (same dancer, so no comparison between methods or dancers).
 * `warningShare` comes from the conversion.
 */
export function genreGate(clips: readonly Clip[], warningShare: number): GenreGate {
  const basic = clips.filter((c) => c.situation === "BM").map((c) => beatClip(c));
  const same: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < basic.length; i++) {
    for (let j = i + 1; j < basic.length; j++) {
      const a = basic[i]!;
      const b = basic[j]!;
      if (a.dancer !== b.dancer) continue;
      const v = distance(a.seq, b.seq);
      if (v != null) (a.ch === b.ch ? same : other).push(v);
    }
  }
  const samples = clips.reduce((n, c) => n + c.frames.length, 0);
  const empty =
    clips.reduce((n, c) => n + c.frames.filter((f) => !Object.keys(f.angles).length).length, 0) /
    (samples || 1);
  const fullLength = basic.filter((c) => c.beats === GATE.beats).length / (basic.length || 1);
  const sameCh = median(same);
  const otherCh = median(other);
  return {
    genre: clips[0]?.genre ?? "",
    basicClips: basic.length,
    freestyleClips: clips.length - basic.length,
    dancers: new Set(basic.map((c) => c.dancer)).size,
    fullLength,
    empty,
    sameCh,
    otherCh,
    passed:
      fullLength === 1 &&
      warningShare <= GATE.warningShare &&
      empty <= GATE.emptyShare &&
      otherCh - sameCh >= GATE.labelGapDeg,
  };
}
