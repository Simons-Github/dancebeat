import { describe, expect, it } from "vitest";

import { aistPoseTrack } from "@/lib/aist";
import { angleDiff } from "@/lib/angle";
import { seededRandom } from "@/lib/random";
import { MOVE_WINDOW_MS, Scorer } from "@/lib/scorer";
import { judge } from "@/lib/scoring";
import type { Angles, Frame } from "@/lib/types";

import { alignmentReport, beatClip } from "../../scripts/ml/alignment";
import { b0Deviation, b1Deviation, moveSamples, windowAngles } from "../../scripts/ml/baselines";
import { dtwDeviation } from "@/lib/sequence";
import { anglesAt, beatMs, mirrorAngles, parseClipName, type Clip } from "../../scripts/ml/clips";
import {
  ANGLE_ORDER,
  MISSING_ANGLE,
  WINDOW_VALUES,
  MIRROR_MIN_DEG,
  encodeWindow,
  mirrorNegative,
  sampleWindow,
  windowKey,
  turnedClip,
  variantYaw,
  YAW_RANGE_DEG,
} from "../../scripts/ml/features";
import { auc, compare, similarity, type ScoredRow } from "../../scripts/ml/metrics";
import { excessNoiseDeg, trackStats } from "../../scripts/ml/noise";
import { chooseCandidate, meanCurve } from "../../scripts/ml/round2";
import { compareNegatives, goCriteria } from "../../scripts/ml/summary";
import {
  CH_FOLDS,
  DANCER_FOLDS,
  WINDOW_FUTURE_MS,
  WINDOW_PAST_MS,
  buildPairs,
  chSplit,
  playerTime,
  rowsFor,
  trainClips,
  trainRows,
  unseenPairs,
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

describe("training rows", () => {
  it("use only training clips and build the negatives like the test pairs", () => {
    for (let d = 0; d < DANCER_FOLDS; d++) {
      for (let c = 0; c < CH_FOLDS; c++) {
        const allowed = new Set(trainClips(CLIPS, d, c).map((t) => t.name));
        const rows = trainRows(CLIPS, d, c);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.some((r) => r.freestyle)).toBe(true);
        for (const r of rows) {
          const windows = [r.ref, r.pos, r.otherCh, r.shift, ...(r.freestyle ? [r.freestyle] : [])];
          for (const w of windows) {
            expect(allowed.has(w.clip)).toBe(true);
            // Every window is laid on the reference's tempo.
            expect(w.bpm).toBe(BY_NAME.get(r.ref.clip)!.bpm);
          }
          const ref = BY_NAME.get(r.ref.clip)!;
          const pos = BY_NAME.get(r.pos.clip)!;
          const other = BY_NAME.get(r.otherCh.clip)!;
          expect(pos.dancer).not.toBe(ref.dancer);
          expect(pos.ch).toBe(ref.ch);
          expect(r.cls).toBe(`${ref.genre}-${ref.ch}`);
          expect(r.pos.beat).toBe(r.ref.beat);
          expect(other.dancer).toBe(pos.dancer);
          expect(other.ch).not.toBe(pos.ch);
          expect(r.shift.clip).toBe(pos.name);
          expect(Math.abs(r.shift.beat - r.pos.beat)).toBe(0.5);
          if (r.freestyle) {
            const free = BY_NAME.get(r.freestyle.clip)!;
            expect([free.situation, free.dancer]).toEqual(["FM", pos.dancer]);
          }
        }
      }
    }
  });
});

describe("features", () => {
  it("sample training windows like the pairs the baselines see", () => {
    const ref = clip("07", "01", 100);
    const player = clip("08", "01", 130);
    const half = beatMs(ref) / 2;
    for (const [shift, offsetMs] of [
      [0, 0],
      [0.5, half],
      [-0.5, -half],
    ] as const) {
      const pair = pairOf(ref, player, { beat: 5, offsetMs });
      const w = windowAngles(ref, player, pair);
      const mine = sampleWindow(player, { clip: player.name, beat: 5 + shift, bpm: 100 }, 0);
      mine.forEach((a, i) => {
        for (const [k, v] of Object.entries(w.player[i]!))
          expect(a[k as keyof Angles]).toBeCloseTo(v as number, 6);
        expect(Object.keys(a)).toEqual(Object.keys(w.player[i]!));
      });
      expect(sampleWindow(ref, { clip: ref.name, beat: 5, bpm: 100 }, 0)).toEqual(w.target);
    }
  });

  it("jitter augmented windows reproducibly", () => {
    const c = clip("07", "01");
    const w = { clip: c.name, beat: 5, bpm: 100 };
    expect(sampleWindow(c, w, 1)).toEqual(sampleWindow(c, w, 1));
    expect(sampleWindow(c, w, 1)).not.toEqual(sampleWindow(c, w, 0));
  });

  it("encode centidegrees and mark missing angles", () => {
    const out = new Int16Array(WINDOW_VALUES);
    const c = clip("07", "01");
    encodeWindow(sampleWindow(c, { clip: c.name, beat: 5, bpm: 100 }, 0), out, 0);
    const k = ANGLE_ORDER.indexOf("leftShoulder");
    expect(out[k]).toBe(Math.round(anglesAt(c, 5 * 600 - WINDOW_PAST_MS).leftShoulder! * 100));
    expect(out[ANGLE_ORDER.indexOf("torsoLean")]).toBe(MISSING_ANGLE);
    expect(() => encodeWindow([], out, 0)).toThrow();
  });

  /** A mocap track of a standing figure that raises and lowers its arms. */
  function track() {
    const joints = Array.from({ length: 120 }, (_, f) => {
      const a = ((40 + 30 * Math.sin(f / 10)) * Math.PI) / 180;
      const arm = (side: 1 | -1, n: number): [number, number, number] => [
        side * (18 + Math.sin(a) * 28 * n),
        145 - Math.cos(a) * 28 * n,
        n * 9,
      ];
      const p = (x: number, y: number, z = 0): [number, number, number] => [x, y, z];
      return [
        p(0, 165, 8),
        p(3, 168, 6),
        p(-3, 168, 6),
        p(7, 166),
        p(-7, 166),
        p(18, 145),
        p(-18, 145),
        arm(1, 1),
        arm(-1, 1),
        arm(1, 2),
        arm(-1, 2),
        p(10, 90),
        p(-10, 90),
        p(14, 48, 12),
        p(-10, 48, 2),
        p(14, 8),
        p(-10, 8),
      ];
    });
    return aistPoseTrack(
      { fps: 60, joints },
      { name: "gHO_sBM_cAll_d19_mHO0_ch01", bpm: 110 },
      { now: 1 },
    ).file;
  }

  const meanDifference = (a: Clip, b: Clip) => {
    let sum = 0;
    let n = 0;
    a.frames.forEach((f, i) => {
      for (const [k, v] of Object.entries(f.angles)) {
        sum += Math.abs(angleDiff(b.frames[i]!.angles[k as keyof Angles]!, v as number));
        n++;
      }
    });
    return sum / n;
  };

  it("turn the camera in the convention of the stored landmarks", () => {
    const file = track();
    const clean = turnedClip(file, 0);
    // Goes through the world points; a mirrored or swapped convention would show here.
    expect(meanDifference(clean, turnedClip(file, 0.01))).toBeLessThan(0.5);
    const turned = meanDifference(clean, turnedClip(file, 30));
    expect(turned).toBeGreaterThan(1);
    expect(turned).toBeLessThan(45);
  });

  it("draw a camera yaw within the range, none for the clean variant", () => {
    expect(variantYaw("a", 0)).toBe(0);
    for (const v of [1, 2, 3]) {
      expect(Math.abs(variantYaw("a", v))).toBeLessThanOrEqual(YAW_RANGE_DEG);
      expect(variantYaw("a", v)).toBe(variantYaw("a", v));
      expect(variantYaw("a", v)).not.toBe(variantYaw("b", v));
    }
  });
});

describe("noise statistics", () => {
  it("measure jitter and missing angles", () => {
    const random = seededRandom(3);
    const frames = Array.from({ length: 4000 }, (_, i) => ({
      timeMs: i * 50,
      landmarks: [],
      angles: (i % 10 === 0
        ? {}
        : { leftElbow: random() * 2, ...(i % 2 ? { leftKnee: 1 } : {}) }) as Angles,
    }));
    const s = trackStats([{ frames }]);
    expect(s.empty).toBeCloseTo(0.1);
    expect(s.joints["leftKnee"]!.missing).toBeCloseTo(4 / 9);
    expect(s.joints["leftElbow"]!.secondDiff).toBeGreaterThan(0.5);
    expect(excessNoiseDeg(1, 2)).toBe(0);
    expect(excessNoiseDeg(1.652, 0)).toBeCloseTo(1, 2);
  });
});

describe("go criteria", () => {
  const pairs = ["a", "b", "c"].flatMap((cls) =>
    [0, 1, 2].flatMap((dancerFold) =>
      (["pos", "otherCh", "shift"] as const).flatMap((type) =>
        Array.from({ length: 20 }, () => pairOf(CLIPS[0]!, CLIPS[0]!, { cls, dancerFold, type })),
      ),
    ),
  );
  const random = seededRandom(9);
  const noise = pairs.map(() => random());
  /** Positives score `gain` above the negatives, plus noise. */
  const method = (gain: number) => pairs.map((p, i) => (p.type === "pos" ? gain : 0) + noise[i]!);
  const criteria = (model: number) =>
    goCriteria(
      compareNegatives(
        pairs,
        { B0: method(0.1), B1: method(0.3), M: method(model) },
        [
          ["M", "B0"],
          ["M", "B1"],
        ],
        100,
      ),
      "M",
      ["B0", "B1"],
    ).map((c) => c.passed);

  it("pass a clearly better model and fail a barely better one", () => {
    expect(criteria(0.8)).toEqual([true, true, true]);
    expect(criteria(0.31)).toEqual([false, true, true]);
    expect(criteria(0)).toEqual([false, false, false]);
  });
});

describe("unseen genres (round 2)", () => {
  const rename = (c: Clip, genre: string): Clip => ({
    ...c,
    genre,
    name: c.name.replace(/^gHO/, `g${genre}`),
  });
  const two = [...CLIPS.map((c) => rename(c, "PO")), ...CLIPS.map((c) => rename(c, "JS"))];
  const lookup = new Map(two.map((c) => [c.name, c]));
  const pairs = unseenPairs(two, "test");

  it("is deterministic and numbers the genres in sorted order", () => {
    expect(unseenPairs([...two].reverse(), "test")).toEqual(pairs);
    for (const p of pairs) {
      expect(p.dancerFold).toBe(p.cls.startsWith("JS") ? 0 : 1);
      expect(p.chFold).toBe(0);
    }
  });

  it("plays every dancer against every other dancer within the genre", () => {
    const seen = new Set<string>();
    for (const p of pairs) {
      const ref = lookup.get(p.ref)!;
      const player = lookup.get(p.player)!;
      expect(ref.genre).toBe(player.genre);
      expect(ref.dancer).not.toBe(player.dancer);
      expect(p.cls.startsWith(ref.genre)).toBe(true);
      if (p.type === "pos") {
        expect(player.ch).toBe(ref.ch);
        seen.add(`${ref.genre}:${player.dancer}>${ref.dancer}`);
      }
      if (p.type === "otherCh") expect(player.ch).not.toBe(ref.ch);
      if (p.type === "freestyle") expect(player.situation).toBe("FM");
      if (p.type === "shift") expect(Math.abs(p.offsetMs)).toBeCloseTo(beatMs(ref) / 2);
      expect(windowFits(ref, player, p.beat, p.offsetMs, 0)).toBe(true);
    }
    expect(seen.size).toBe(2 * 3 * 2);
    expect(new Set(pairs.map((p) => p.type)).size).toBe(5);
  });

  it("builds training rows only from the clips it is given", () => {
    const pool = two.filter((c) => c.genre === "PO");
    const rows = rowsFor(pool, "train-v2");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toEqual(rowsFor(pool, "train-v2"));
    for (const r of rows) {
      for (const w of [r.ref, r.pos, r.otherCh, r.shift, ...(r.freestyle ? [r.freestyle] : [])])
        expect(w.clip.startsWith("gPO")).toBe(true);
      expect(lookup.get(r.otherCh.clip)!.dancer).toBe(lookup.get(r.pos.clip)!.dancer);
    }
    // All dancers and all choreographies play.
    expect(new Set(rows.map((r) => lookup.get(r.pos.clip)!.dancer)).size).toBe(3);
    expect(new Set(rows.map((r) => r.cls)).size).toBe(10);
  });
});

describe("mirrored negatives", () => {
  const pose = (angles: Angles): Clip => {
    const c = clip("07", "01");
    return { ...c, frames: c.frames.map((f) => ({ ...f, angles })) };
  };
  const window = { clip: pose({}).name, beat: 5, bpm: 100 };

  it("swap the sides of the sampled window", () => {
    const c = pose({ leftShoulder: 90, rightShoulder: 10, leftElbow: 0, rightElbow: 0 });
    const mirrored = mirrorNegative(c, window)!;
    expect(mirrored).toEqual({ ...window, mirror: true });
    expect(windowKey(mirrored)).not.toBe(windowKey(window));
    expect(sampleWindow(c, mirrored, 0)[0]).toEqual(mirrorAngles(sampleWindow(c, window, 0)[0]!));
  });

  it("are skipped for symmetric moves", () => {
    const near = MIRROR_MIN_DEG - 1;
    const c = pose({ leftShoulder: 50 + near, rightShoulder: 50, leftElbow: 5, rightElbow: 5 });
    expect(mirrorNegative(c, window)).toBeNull();
    expect(mirrorNegative(pose({}), window)).toBeNull();
  });
});

describe("round 2 selection", () => {
  const curve = (...v: [number, number][]) =>
    v.map(([otherCh, shift], i) => ({ epoch: i + 1, otherCh, shift }));

  it("averages the folds epoch by epoch", () => {
    const mean = meanCurve([curve([0.6, 0.5], [0.8, 0.6]), curve([0.8, 0.5], [0.6, 0.8])]);
    expect(mean.map((m) => m.otherCh)).toEqual([0.7, 0.7]);
    expect(mean[1]!.shift).toBeCloseTo(0.7);
    expect(() => meanCurve([curve([0.5, 0.5]), []])).toThrow();
  });

  it("takes each candidate's best epoch and skips those weaker at half a beat than B1", () => {
    const curves = {
      a: curve([0.7, 0.6], [0.75, 0.6], [0.75, 0.9]),
      b: curve([0.9, 0.4]),
      c: curve([0.72, 0.7]),
    };
    const { choices, winner } = chooseCandidate(curves, 0.55);
    expect(choices.map((c) => [c.name, c.best.epoch, c.allowed])).toEqual([
      ["a", 2, true],
      ["b", 1, false],
      ["c", 1, true],
    ]);
    expect(winner?.name).toBe("a");
    expect(chooseCandidate(curves, 0.95).winner).toBeNull();
  });

  it("scores a method with several models by the mean AUC of the models", () => {
    const pairs = (["pos", "otherCh"] as const).map((type) =>
      pairOf(CLIPS[0]!, CLIPS[0]!, { type }),
    );
    const result = compareNegatives(
      pairs,
      {
        good: [1, 0],
        mixed: [
          [1, 0],
          [0, 1],
        ],
      },
      [["good", "mixed"]],
      10,
    ).otherCh!;
    expect(result.methods["good"]!.value).toBe(1);
    expect(result.methods["mixed"]!.value).toBe(0.5);
    expect(result.differences["good-mixed"]!.value).toBe(0.5);
  });
});
