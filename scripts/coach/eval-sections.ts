// Validates the lesson sections (run: `bun scripts/coach/eval-sections.ts`):
// (a) generated choreographies with a known phrase plan: are repeated phrases found?
// (b) AIST clips: the same choreography by another dancer should match, other choreographies
//     not, for mocap and tracker data. Needs DANCEBEAT_TRACKER_DIR and DANCEBEAT_AIST_JSON_DIR.
// The threshold is chosen on "dev" (seeds and clips); "test" and "fresh" only report the chosen
// one. Dev clips are paired with the mocap of the other split's dancer (as in the other benches).
import { readFileSync } from "node:fs";
import path from "node:path";

import { DEFAULT_STYLE, generateChoreo, planStructure } from "../../src/lib/generator/index.ts";
import {
  REPEAT_THRESHOLD_DEG,
  SECTION_BEATS,
  lessonSections,
  sampleSection,
  sectionDistance,
} from "../../src/lib/lesson/sections.ts";
import { MotionPackSchema } from "../../src/lib/schema.ts";
import type { Angles, Frame } from "../../src/lib/types.ts";
import { CLIPS, root, type BenchClip } from "../tracker/data.ts";
import { runName } from "../tracker/degrade.ts";
import { quantile, type TimedAngles } from "../tracker/metrics.ts";
import {
  CHOREOS,
  bpmOf,
  choreoOf,
  otherDancer,
  readRun,
  trackerSeries,
  truthFor,
} from "../tracker/runs.ts";

const THRESHOLDS = [...new Set([5, 8, 12, 15, 20, 25, 32, REPEAT_THRESHOLD_DEG])].sort(
  (a, b) => a - b,
);
const pct = (hits: number, total: number) =>
  total ? `${((100 * hits) / total).toFixed(1)} % (${hits}/${total})` : "-";

// ---- (a) generator ----

const pack = MotionPackSchema.parse(
  JSON.parse(readFileSync(path.join(root, "src/data/motion-pack.json"), "utf8")),
);

const cases = (prefix: string, seeds: number) =>
  Array.from({ length: seeds }, (_, seed) =>
    ([90, 110, 128] as const).flatMap((bpm) =>
      ([1, 2, 3] as const).map((difficulty) => {
        const input = {
          bpm,
          beatPhaseMs: 0,
          durationMs: 90_000,
          style: DEFAULT_STYLE,
          difficulty,
          seed: `${prefix}-${seed}`,
        };
        return { bpm, plan: planStructure(input), choreo: generateChoreo(input, pack) };
      }),
    ),
  ).flat();

/** `skip`: drop the first moves, so the first move no longer starts a phrase. */
function generator(data: ReturnType<typeof cases>, threshold: number, skip = 0) {
  let truePairs = 0,
    found = 0,
    falsePairs = 0,
    otherPairs = 0,
    starts = 0,
    aligned = 0;
  const times: number[] = [];
  for (const { bpm, plan, choreo } of data) {
    const beatMs = 60_000 / bpm;
    const started = performance.now();
    const sections = lessonSections(
      { bpm, frames: choreo.frames, moves: choreo.moves.slice(skip) },
      threshold,
    );
    times.push(performance.now() - started);
    const groupAt = new Map(sections.map((s) => [Math.round(s.startMs / beatMs), s.group]));
    // Phrases with moves left after the skip.
    const phrases = plan.phrases.slice(skip ? 1 : 0);
    for (const p of phrases) {
      starts++;
      if (groupAt.has(p.startBeat)) aligned++;
    }
    phrases.forEach((a, i) => {
      for (const b of phrases.slice(i + 1)) {
        const ga = groupAt.get(a.startBeat);
        const same = ga !== undefined && ga === groupAt.get(b.startBeat);
        if (a.key === b.key) {
          truePairs++;
          if (same) found++;
        } else {
          otherPairs++;
          if (same) falsePairs++;
        }
      }
    });
  }
  return {
    recall: pct(found, truePairs),
    false: pct(falsePairs, otherPairs),
    // Share of grouped phrase pairs that are wrong.
    wrongOfGrouped: pct(falsePairs, falsePairs + found),
    aligned: pct(aligned, starts),
    msMax: Math.max(...times).toFixed(1),
  };
}

// ---- (b) AIST ----

const toFrames = (series: readonly TimedAngles[]): Frame[] =>
  series.map((s) => ({ timeMs: s.timeMs, landmarks: [], angles: s.angles ?? {} }));

/** The whole 8-counts of a clip (clip time 0 lies on the beat grid; 90 % must be there). */
function windows(series: readonly TimedAngles[], bpm: number): Angles[][] {
  const frames = toFrames(series);
  const beatMs = 60_000 / bpm;
  const beats = (frames.at(-1)?.timeMs ?? 0) / beatMs;
  const count = Math.floor(beats / SECTION_BEATS + 0.1);
  return Array.from({ length: count }, (_, i) =>
    sampleSection(frames, i * SECTION_BEATS * beatMs, SECTION_BEATS, beatMs),
  );
}

/** Distances of the 8-counts at the same position of two takes. */
function distances(a: Angles[][], b: Angles[][]): number[] {
  return a.slice(0, b.length).flatMap((w, i) => sectionDistance(w, b[i]!) ?? []);
}

interface Pairs {
  same: number[];
  different: number[];
}

const mocap = (clip: string, seenBy: string) =>
  windows(truthFor(clip, "c01", seenBy).series, bpmOf(clip));

const tracked = (clip: string) => {
  const run = readRun(runName(clip, "c01", "lite"));
  return run ? windows(trackerSeries(run), bpmOf(clip)) : null;
};

function aist(split: BenchClip["split"], source: "mocap" | "tracker"): Pairs {
  const pairs: Pairs = { same: [], different: [] };
  for (const c of CLIPS.filter((x) => x.split === split)) {
    const own = source === "mocap" ? mocap(c.clip, c.clip) : tracked(c.clip);
    if (!own) continue;
    for (const ch of CHOREOS) {
      const other = mocap(otherDancer(c, ch), c.clip);
      pairs[ch === choreoOf(c.clip) ? "same" : "different"].push(...distances(own, other));
    }
  }
  return pairs;
}

/** Tracker against tracker, two dancers: only where both were tracked (ch01/ch02 dev and fresh). */
function trackerBoth(): Pairs {
  const pairs: Pairs = { same: [], different: [] };
  for (const a of CLIPS.filter((x) => x.split === "dev"))
    for (const b of CLIPS.filter((x) => x.split === "fresh" && x.genre === a.genre)) {
      const wa = tracked(a.clip),
        wb = tracked(b.clip);
      if (!wa || !wb) continue;
      pairs[choreoOf(a.clip) === choreoOf(b.clip) ? "same" : "different"].push(
        ...distances(wa, wb),
      );
    }
  return pairs;
}

/** One dancer, as in one imported video: 8-counts of a clip among each other, and other clips. */
function oneDancer(split: BenchClip["split"], source: "mocap" | "tracker"): Pairs {
  const pairs: Pairs = { same: [], different: [] };
  const clips = CLIPS.filter((c) => c.split === split).map((c) => ({
    ...c,
    w: (source === "mocap" ? mocap(c.clip, c.clip) : tracked(c.clip)) ?? [],
  }));
  for (const a of clips) {
    a.w.forEach((x, i) => a.w.slice(i + 1).forEach((y) => pairs.same.push(...distances([x], [y]))));
    for (const b of clips)
      if (a.genre === b.genre && a.clip < b.clip)
        for (const x of a.w) for (const y of b.w) pairs.different.push(...distances([x], [y]));
  }
  return pairs;
}

/** "same" here is only "same clip": the two 8-counts need not show the same move. */
const describeOne = (split: BenchClip["split"], source: "mocap" | "tracker", threshold: number) => {
  const p = oneDancer(split, source);
  return (
    `${split} ${source}, one dancer: 8-counts of one clip match ` +
    `${pct(p.same.filter((d) => d <= threshold).length, p.same.length)}, other choreography ` +
    pct(p.different.filter((d) => d <= threshold).length, p.different.length)
  );
};

const auc = ({ same, different }: Pairs) => {
  let wins = 0;
  for (const s of same) for (const d of different) wins += s < d ? 1 : s === d ? 0.5 : 0;
  return wins / (same.length * different.length);
};

const describe = (name: string, p: Pairs, threshold: number) =>
  `${name}: match same ${pct(p.same.filter((d) => d <= threshold).length, p.same.length)}, ` +
  `match different ${pct(p.different.filter((d) => d <= threshold).length, p.different.length)}, ` +
  `median ${quantile(p.same, 0.5).toFixed(1)}° vs ${quantile(p.different, 0.5).toFixed(1)}°, ` +
  `AUC ${auc(p).toFixed(2)}`;

// ---- report ----

const dev = cases("dev", 12);
const devMocap = aist("dev", "mocap");
const devTracker = aist("dev", "tracker");

console.log("Dev sweep (threshold in degrees)");
for (const t of THRESHOLDS) {
  const g = generator(dev, t);
  console.log(`\n${t}°  generator recall ${g.recall}, false ${g.false}`);
  console.log(`    ${describe("mocap", devMocap, t)}`);
  console.log(`    ${describe("tracker", devTracker, t)}`);
  console.log(`    ${describeOne("dev", "mocap", t)}`);
  console.log(`    ${describeOne("dev", "tracker", t)}`);
}

const T = REPEAT_THRESHOLD_DEG;
console.log(`\nReport at the chosen threshold ${T}°`);
// Seeds not looked at while building ("test-*" was, before a fix to merged sections).
const held = cases("held", 20);
console.log("generator, unseen seeds", generator(held, T));
console.log("generator, unseen seeds, without the first two moves", generator(held, T, 2));
for (const split of ["test", "fresh"] as const)
  for (const source of ["mocap", "tracker"] as const) {
    console.log(describe(`${split} ${source}, other dancer`, aist(split, source), T));
    console.log(describeOne(split, source, T));
  }
console.log(describe("tracker vs tracker (dev x fresh dancers)", trackerBoth(), T));

const difficulties = held.flatMap((c) =>
  lessonSections({ bpm: c.bpm, ...c.choreo }).map((s) => s.difficulty),
);
console.log(
  "difficulty p10/p50/p90, generator:",
  [0.1, 0.5, 0.9].map((q) => quantile(difficulties, q).toFixed(2)).join(" "),
);

// Speed: a 4 minute song at 128 BPM.
const long = generateChoreo(
  {
    bpm: 128,
    beatPhaseMs: 0,
    durationMs: 240_000,
    style: DEFAULT_STYLE,
    difficulty: 3,
    seed: "x",
  },
  pack,
);
const runs = Array.from({ length: 10 }, () => {
  const started = performance.now();
  lessonSections({ bpm: 128, ...long });
  return performance.now() - started;
});
console.log(
  `4 min song: median ${quantile(runs, 0.5).toFixed(1)} ms, first ${runs[0]!.toFixed(1)} ms`,
);
