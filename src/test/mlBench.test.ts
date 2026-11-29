import { describe, expect, it } from "vitest";

import { seededRandom } from "@/lib/random";
import { MOVE_WINDOW_MS, Scorer } from "@/lib/scorer";
import { judge } from "@/lib/scoring";
import type { Angles, Frame } from "@/lib/types";

import { alignmentReport, beatClip } from "../../scripts/ml/alignment";
import { b0Deviation, b1Deviation, dtwDeviation, moveSamples } from "../../scripts/ml/baselines";
import { anglesAt, beatMs, mirrorAngles, parseClipName, type Clip } from "../../scripts/ml/clips";
import { auc, compare, similarity, type ScoredRow } from "../../scripts/ml/metrics";
import {
  CH_FOLDS,
  DANCER_FOLDS,
  WINDOW_FUTURE_MS,
  WINDOW_PAST_MS,
  buildPairs,
  chSplit,
  playerTime,
  trainClips,
  windowFits,
  type Pair,
} from "../../scripts/ml/pairs";

const CHS = Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, "0"));
const DANCERS = ["07", "08", "09"];

/** 16 beats of seeded random arm and leg angles, one frame per 50 ms. */
function clip(
  dancer: string,
  ch: string,
  bpm = 100,
  situation: Clip["situation"] = "BM",
  music = "mHO0",
): Clip {
  const name = `gHO_s${situation}_cAll_d${dancer}_${music}_ch${ch}`;
  const random = seededRandom(Number(dancer) * 1000 + Number(ch) * 10 + bpm);
  const durationMs = Math.ceil((16 * 60_000) / bpm / 50) * 50;
  const frames: Frame[] = [];
  for (let t = 0; t <= durationMs; t += 50) {
    const a = () => Math.round(random() * 120 - 60);
    frames.push({
      timeMs: t,
      landmarks: [],
      angles: { leftShoulder: a(), rightShoulder: a(), leftElbow: a(), leftKnee: a() },
    });
  }
  return { name, genre: "HO", situation, dancer, music, ch, bpm, durationMs, frames };
}

const CLIPS: Clip[] = DANCERS.flatMap((d) => [
  ...CHS.flatMap((ch) => [clip(d, ch, 100), clip(d, ch, 130, "BM", "mHO4")]),
  clip(d, "01", 90, "FM"),
]);
const BY_NAME = new Map(CLIPS.map((c) => [c.name, c]));
const PAIRS = buildPairs(CLIPS);

const pairOf = (ref: Clip, player: Clip, extra: Partial<Pair> = {}): Pair => ({
  split: "test",
  dancerFold: 0,
  chFold: 0,
  cls: "HO-01",
  type: "pos",
  ref: ref.name,
  player: player.name,
  beat: 4,
  offsetMs: 0,
  phaseMs: 0,
  mirror: false,
  ...extra,
});

describe("clips", () => {
  it("reads AIST names with and without the video prefix", () => {
    expect(parseClipName("AIST++ gWA_sFM_cAll_d25_mWA1_ch03")).toEqual({
      genre: "WA",
      situation: "FM",
      dancer: "25",
      music: "mWA1",
      ch: "03",
    });
    expect(parseClipName("my-video.mp4")).toBeNull();
  });

  it("mirrors sides and the torso lean, twice is the identity", () => {
    const a: Angles = { leftElbow: 10, rightKnee: -20, torsoLean: 5 };
    expect(mirrorAngles(a)).toEqual({ rightElbow: 10, leftKnee: -20, torsoLean: -5 });
    expect(mirrorAngles(mirrorAngles(a))).toEqual(a);
  });
});

describe("splits", () => {
  it("keeps test, validation and training choreographies apart and tests each once", () => {
    const tested: string[] = [];
    for (let fold = 0; fold < CH_FOLDS; fold++) {
      const { test, val, train } = chSplit("HO", CHS, fold);
      expect([test.length, val.length, train.length]).toEqual([2, 2, 6]);
      expect(new Set([...test, ...val, ...train]).size).toBe(10);
      tested.push(...test);
    }
    expect(tested.sort()).toEqual(CHS);
  });

  it("never lets the test dancer or a test choreography into validation", () => {
    for (let d = 0; d < DANCER_FOLDS; d++) {
      for (let c = 0; c < CH_FOLDS; c++) {
        const run = PAIRS.filter((p) => p.dancerFold === d && p.chFold === c);
        const split = chSplit("HO", CHS, c);
        const held = DANCERS[d]!;
        for (const p of run) {
          const ref = BY_NAME.get(p.ref)!;
          const player = BY_NAME.get(p.player)!;
          expect(ref.dancer).not.toBe(held);
          expect(ref.dancer).not.toBe(player.dancer);
          if (p.split === "test") expect(player.dancer).toBe(held);
          else expect(player.dancer).not.toBe(held);
          const allowed = p.split === "test" ? split.test : split.val;
          expect(allowed).toContain(ref.ch);
          if (player.situation === "BM") expect(allowed).toContain(player.ch);
        }
      }
    }
  });
});

describe("training split", () => {
  it("shares nothing with test or validation in any run", () => {
    for (let d = 0; d < DANCER_FOLDS; d++) {
      for (let c = 0; c < CH_FOLDS; c++) {
        const train = trainClips(CLIPS, d, c);
        const names = new Set(train.map((t) => t.name));
        const run = PAIRS.filter((p) => p.dancerFold === d && p.chFold === c);
        expect(run.length).toBeGreaterThan(0);
        for (const p of run) {
          expect(names.has(p.ref)).toBe(false);
          expect(names.has(p.player)).toBe(false);
        }
        const split = chSplit("HO", CHS, c);
        for (const clip of train) {
          expect(clip.dancer).not.toBe(DANCERS[d]);
          if (clip.situation === "BM") expect(split.train).toContain(clip.ch);
        }
        // Two dancers × six choreographies × two clips each, plus their freestyle clips.
        expect(train).toHaveLength(2 * 6 * 2 + 2);
      }
    }
  });
});

describe("pairs", () => {
  it("is deterministic", () => {
    expect(buildPairs([...CLIPS].reverse())).toEqual(PAIRS);
  });

  it("labels positives and negatives correctly", () => {
    const types = new Set(PAIRS.map((p) => p.type));
    expect([...types].sort()).toEqual(["freestyle", "mirror", "otherCh", "pos", "shift"]);
    for (const p of PAIRS) {
      const ref = BY_NAME.get(p.ref)!;
      const player = BY_NAME.get(p.player)!;
      if (p.type === "pos" || p.type === "shift" || p.type === "mirror")
        expect(player.ch).toBe(ref.ch);
      if (p.type === "otherCh") expect(player.ch).not.toBe(ref.ch);
      if (p.type === "freestyle") expect(player.situation).toBe("FM");
      else expect(player.situation).toBe("BM");
      // Half a beat, never a whole phrase (the moves repeat every 4 and 8 beats).
      if (p.type === "shift") expect(Math.abs(p.offsetMs)).toBeCloseTo(beatMs(ref) / 2);
      else if (p.type !== "freestyle") expect(p.offsetMs).toBe(0);
      expect(p.mirror).toBe(p.type === "mirror");
      expect(windowFits(ref, player, p.beat, p.offsetMs, 0)).toBe(true);
    }
    expect(PAIRS.some((p) => p.split === "val" && p.type === "freestyle")).toBe(false);
  });

  it("keeps beats on top of each other across tempi", () => {
    const ref = clip("07", "01", 100);
    const player = clip("08", "01", 130);
    expect(playerTime(ref, player, 0, 5 * beatMs(ref))).toBeCloseTo(5 * beatMs(player));
    expect(playerTime(ref, player, beatMs(ref) / 2, 0)).toBeCloseTo(beatMs(player) / 2);
  });

  it("rejects windows outside a clip", () => {
    const c = clip("07", "01");
    expect(windowFits(c, c, 0, 0, 0)).toBe(false);
    expect(windowFits(c, c, Math.ceil(WINDOW_PAST_MS / beatMs(c)), 0, 0)).toBe(true);
    expect(windowFits(c, c, 16, 0, 0)).toBe(false);
  });
});

describe("baselines", () => {
  const ref = clip("07", "01");

  it("score a clip against itself with 0", () => {
    // Phase 50 puts one of B0's samples exactly on the move time.
    expect(b0Deviation(ref, ref, pairOf(ref, ref, { phaseMs: 50 }))).toBeCloseTo(0);
    expect(b1Deviation(ref, ref, pairOf(ref, ref))).toBeCloseTo(0);
  });

  it("B0 rates a move like the game's scorer", () => {
    const ratings = new Set<string>();
    for (let i = 0; i < 40; i++) {
      // Blend between the reference and another dancer to cover several ratings.
      const other = clip("08", CHS[i % 10]!);
      const k = (i % 8) / 7;
      const player: Clip = {
        ...other,
        frames: other.frames.map((f, j) => ({
          ...f,
          angles: Object.fromEntries(
            Object.entries(f.angles).map(([key, v]) => {
              const base = ref.frames[j]!.angles[key as keyof Angles]!;
              return [key, base + ((v as number) - base) * k];
            }),
          ),
        })),
      };
      const pair = pairOf(ref, player, { beat: 2 + (i % 12), phaseMs: (i * 13) % 100 });
      const { moveMs, samples } = moveSamples(ref, player, pair);
      const scorer = new Scorer({
        frames: ref.frames,
        moves: [{ timeMs: moveMs, label: "m", iconId: "i", gold: false }],
      });
      const results = samples.flatMap((s) => scorer.sample(s.timeMs, s.angles));
      results.push(...scorer.sample(moveMs + MOVE_WINDOW_MS + 1, null));
      const rating = judge(b0Deviation(ref, player, pair));
      expect(results.map((r) => r.rating)).toEqual([rating]);
      expect(samples.every((s) => Math.abs(s.timeMs - moveMs) <= MOVE_WINDOW_MS)).toBe(true);
      ratings.add(rating);
    }
    expect(ratings.size).toBeGreaterThan(2);
  });

  it("DTW forgives a shift inside the band only", () => {
    const seq = [0, 30, 60, 90, 120, 150, 120, 90, 60, 30, 0].map((v) => ({ leftShoulder: v }));
    const late = (n: number) => [...Array.from({ length: n }, () => seq[0]!), ...seq].slice(0, 11);
    const aligned = dtwDeviation(seq, late(1), 2)!;
    expect(aligned).toBeLessThan(dtwDeviation(seq, late(1), 0)!);
    expect(dtwDeviation(seq, late(5), 2)!).toBeGreaterThan(aligned);
  });

  it("is null without judgeable poses and never counts them as a match", () => {
    const empty: Clip = { ...ref, frames: ref.frames.map((f) => ({ ...f, angles: {} })) };
    expect(b0Deviation(ref, empty, pairOf(ref, empty))).toBeNull();
    expect(b1Deviation(ref, empty, pairOf(ref, empty))).toBeNull();
    const seq = Array.from({ length: 4 }, () => ({ leftShoulder: 0 }));
    expect(dtwDeviation(seq, [seq[0]!, {}, seq[0]!, seq[0]!], 1)).toBeCloseTo(0);
    expect(similarity(null)).toBe(-Infinity);
  });

  it("looks only at the window around the move", () => {
    const pair = pairOf(ref, ref);
    const t = pair.beat * beatMs(ref);
    const other = clip("08", "02");
    const outside: Clip = {
      ...ref,
      frames: ref.frames.map((f, i) =>
        f.timeMs < t - WINDOW_PAST_MS - 50 || f.timeMs > t + WINDOW_FUTURE_MS + 50
          ? other.frames[i]!
          : f,
      ),
    };
    expect(anglesAt(outside, 0)).not.toEqual(anglesAt(ref, 0));
    expect(b1Deviation(ref, outside, pair)).toBeCloseTo(0);
  });
});

describe("metrics", () => {
  const row = (positive: boolean, score: number, cls = "a", run = "0-0"): ScoredRow => ({
    run,
    cls,
    positive,
    score,
  });

  it("computes the AUC with ties and unjudgeable rows", () => {
    expect(auc([row(true, 2), row(false, 1)])).toBe(1);
    expect(auc([row(true, 1), row(false, 2)])).toBe(0);
    expect(auc([row(true, 1), row(false, 1)])).toBe(0.5);
    expect(auc([row(true, -Infinity), row(false, -Infinity)])).toBe(0.5);
    expect(auc([row(true, -Infinity), row(false, -90)])).toBe(0);
    expect(auc([row(true, 3), row(true, 1), row(false, 2), row(false, 0)])).toBe(0.75);
    expect(auc([row(true, 1)])).toBeNull();
  });

  it("compares methods with a seeded, paired bootstrap", () => {
    const make = (gain: number) =>
      ["a", "b", "c", "d"].flatMap((cls, i) =>
        ["0-0", "1-0"].flatMap((run) => [
          row(true, i + gain, cls, run),
          row(false, i + 0.5, cls, run),
        ]),
      );
    const methods = { good: make(5), bad: make(0) };
    const run = () => compare(methods, [["good", "bad"]], { iterations: 50, seed: 1 });
    const c = run();
    expect(c).toEqual(run());
    expect(c.methods["good"]!.value).toBe(1);
    expect(c.differences["good-bad"]!.low).toBeGreaterThan(0);
    expect(Object.keys(c.folds["good"]!)).toEqual(["0", "1"]);
  });
});

describe("alignment", () => {
  it("reports lengths and keeps within-clip comparisons at 0", () => {
    const clips = DANCERS.flatMap((d) => ["01", "02"].map((ch) => beatClip(clip(d, ch))));
    const report = alignmentReport(clips);
    expect(report.lengths).toEqual({ "16": 6 });
    expect(report.clips).toBe(6);
    expect(report.offsetCheck.map((c) => c.limbs)).toEqual(["arms", "legs"]);
    expect(report.medians.otherDancerSameCh).toBeGreaterThan(0);
  });
});
