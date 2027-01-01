// Does the run feedback (src/lib/feedback/analyze.ts) tell the truth? Professionals of AIST play the
// player, another professional dancing the same choreography is the reference.
// Run: DANCEBEAT_TRACKER_DIR=… DANCEBEAT_AIST_JSON_DIR=… bun scripts/coach/eval-feedback.ts
// Default: development data only. --final: held-out data (look once). --calibrate: the constants.
// Mocap: genres HO, JB, LH are development, LO, MH, WA test: no dancer of the mocap test went into
// the tolerances (but tracker dev, used to choose the ranking, had them as references).
import { readdirSync } from "node:fs";

import {
  analyzeRun,
  type JointFeedback,
  type Section,
  type SectionFeedback,
} from "../../src/lib/feedback/analyze.ts";
import { angleDiff } from "../../src/lib/angle.ts";
import { seededRandom } from "../../src/lib/random.ts";
import type { AngleKey, Angles } from "../../src/lib/types.ts";
import { ANGLE_ORDER } from "../ml/features.ts";
import { compare, similarity, type ScoredRow } from "../ml/metrics.ts";
import { CLIPS, jointsDir, type BenchClip } from "../tracker/data.ts";
import {
  liveSamples,
  moveDeviations,
  quantile,
  referenceChoreo,
  type Reference,
  type TimedAngles,
} from "../tracker/metrics.ts";
import { bpmOf, truthFor } from "../tracker/runs.ts";
import { loadTakes } from "../tracker/takes.ts";

const final = process.argv.includes("--final");
const calibrate = process.argv.includes("--calibrate");
const DEV_GENRES = ["HO", "JB", "LH"];
const TEST_GENRES = ["LO", "MH", "WA"];
const SECTION_BEATS = 8;
const ERRORS_DEG = [30, 45];
const ITERATIONS = 2000;
/** Other choreographies per take (mocap); the tracker takes bring their own three. */
const NEGATIVES = 3;

interface Item {
  /** Bootstrap unit. */
  cls: string;
  genre: string;
  bpm: number;
  player: TimedAngles[];
  /** Mocap of the same performance, for the injected error. */
  own: TimedAngles[];
  right: TimedAngles[];
  wrong: TimedAngles[][];
}

// ---- data ----

const cache = new Map<string, TimedAngles[]>();
function mocap(clip: string): TimedAngles[] {
  let series = cache.get(clip);
  if (!series) cache.set(clip, (series = truthFor(clip, "c01").series));
  return series;
}

/** Basic dances that two dancers performed to the same music. */
function mocapItems(genres: readonly string[]): Item[] {
  const groups = new Map<string, string[]>();
  for (const file of readdirSync(jointsDir).sort()) {
    const m = /^g(\w\w)_sBM_cAll_d\d\d_(m\w\w\d)_(ch\d\d)\.aist\.json$/.exec(file);
    if (!m || !genres.includes(m[1]!)) continue;
    const key = `${m[1]} ${m[2]} ${m[3]}`;
    groups.set(key, [...(groups.get(key) ?? []), file.replace(".aist.json", "")]);
  }
  const keys = [...groups.keys()].filter((k) => groups.get(k)!.length === 2);
  return keys.flatMap((key) => {
    const [genre, music, ch] = key.split(" ") as [string, string, string];
    const siblings = keys.filter((k) => k.startsWith(`${genre} ${music} `));
    const at = siblings.indexOf(key);
    return [0, 1].map((side): Item => {
      const clip = groups.get(key)![side]!;
      const dancer = /_(d\d\d)_/.exec(groups.get(key)![1 - side]!)![1]!;
      // Other choreographies of the same music, by the reference dancer where possible.
      const wrong = Array.from({ length: NEGATIVES }, (_, i) => {
        const other = groups.get(siblings[(at + i + 1) % siblings.length]!)!;
        return mocap(other.find((c) => c.includes(`_${dancer}_`)) ?? other[0]!);
      });
      return {
        cls: `${genre} ${ch}`,
        genre,
        bpm: bpmOf(clip),
        player: liveSamples(mocap(clip)),
        own: mocap(clip),
        right: mocap(groups.get(key)![1 - side]!),
        wrong,
      };
    });
  });
}

function trackerItems(splits: readonly BenchClip["split"][], genres: readonly string[]): Item[] {
  return splits
    .flatMap((s) => loadTakes(s, { view: "c01", model: "lite", degradation: null }))
    .filter((t) => genres.includes(t.genre))
    .map((t) => ({
      cls: t.clip,
      genre: t.genre,
      bpm: t.bpm,
      player: liveSamples(t.player),
      own: t.own,
      right: t.others[t.choreo]!,
      wrong: Object.entries(t.others)
        .filter(([ch]) => ch !== t.choreo)
        .map(([, series]) => series),
    }));
}

// ---- analysis ----

/** Whole 8-beat sections that both the reference and the player cover. */
function setUp(truth: TimedAngles[], item: Item) {
  const end = item.player.at(-1)?.timeMs ?? 0;
  const ref = referenceChoreo(truth, item.bpm, end);
  const length = (SECTION_BEATS * 60_000) / item.bpm;
  const limit = Math.min(end, truth.at(-1)?.timeMs ?? 0) + 100;
  const sections: Section[] = [];
  for (let s = 0; s + length <= limit; s += length)
    sections.push({ startMs: s, endMs: s + length });
  return { ref, sections };
}

const run = (truth: TimedAngles[], item: Item, player = item.player) => {
  const { ref, sections } = setUp(truth, item);
  return analyzeRun(ref.frames, sections, player).sections;
};

/** Today's rule per section: mean of the best single pose per beat. */
function poseRule(ref: Reference, item: Item, section: Section): number | null {
  const moves = ref.moves.filter((m) => m.timeMs >= section.startMs && m.timeMs < section.endMs);
  const devs = moveDeviations({ ...ref, moves }, item.player).flatMap((d) => d ?? []);
  return devs.length ? devs.reduce((a, b) => a + b, 0) / devs.length : null;
}

function separation(items: readonly Item[]) {
  const rows: Record<"feedback" | "pose", ScoredRow[]> = { feedback: [], pose: [] };
  for (const item of items) {
    [item.right, ...item.wrong].forEach((truth, i) => {
      const { ref, sections } = setUp(truth, item);
      const result = analyzeRun(ref.frames, sections, item.player).sections;
      for (const s of result) {
        const row = { run: item.genre, cls: item.cls, positive: i === 0 };
        rows.feedback.push({ ...row, score: similarity(s.deviationDeg) });
        rows.pose.push({ ...row, score: similarity(poseRule(ref, item, s)) });
      }
    });
  }
  const result = compare(rows, [["feedback", "pose"]], { iterations: ITERATIONS, seed: 1 });
  return { sections: rows.feedback.length, ...result.methods, diff: result.differences };
}

const pct = (n: number, d: number) => `${((100 * n) / (d || 1)).toFixed(1)} %`;

interface Count {
  cls: string;
  hits: number;
  trials: number;
}

/** A share with its 95 % interval, resampling whole clusters (clips or choreographies). */
function share(counts: readonly Count[]) {
  const clusters = new Map<string, [number, number]>();
  for (const c of counts) {
    const sum = clusters.get(c.cls) ?? [0, 0];
    clusters.set(c.cls, [sum[0] + c.hits, sum[1] + c.trials]);
  }
  const all = [...clusters.values()];
  const of = (v: readonly [number, number][]) =>
    v.reduce((n, c) => n + c[0], 0) / (v.reduce((n, c) => n + c[1], 0) || 1);
  const random = seededRandom(1);
  const drawn = Array.from({ length: ITERATIONS }, () =>
    of(all.map(() => all[Math.floor(random() * all.length)]!)),
  );
  const f = (x: number) => (100 * x).toFixed(1);
  return `${f(of(all))} % (${f(quantile(drawn, 0.025))}-${f(quantile(drawn, 0.975))})`;
}

function falseAlarms(items: readonly Item[]) {
  const results = items.map((item) => run(item.right, item));
  const sections = results.flat().filter((s) => s.status === "ok");
  const judged = sections.reduce((n, s) => n + s.ranked.length, 0);
  const flags = sections.reduce((n, s) => n + s.focus.length, 0);
  const perJoint = ANGLE_ORDER.map((k) => {
    const with_ = sections.filter((s) => s.joints[k]);
    return `${k} ${pct(with_.filter((s) => s.focus.includes(k)).length, with_.length)}`;
  });
  return {
    sections: sections.length,
    unknown: results.flat().length - sections.length,
    anyJointPerSection: share(
      results.map((r, i) => ({
        cls: items[i]!.cls,
        hits: r.filter((x) => x.focus.length).length,
        trials: r.filter((x) => x.status === "ok").length,
      })),
    ),
    anyJointPerClip: share(
      results.map((r, i) => ({
        cls: items[i]!.cls,
        hits: r.some((x) => x.focus.length) ? 1 : 0,
        trials: 1,
      })),
    ),
    perJointSection: pct(flags, judged),
    perJoint: perJoint.join(", "),
  };
}

const shifted = (a: Angles | null, key: AngleKey, by: number): Angles | null =>
  a?.[key] == null ? a : { ...a, [key]: angleDiff(a[key] + by, 0) };

/** Shifts one joint of one section and asks which joint the feedback names first. */
function injected(items: readonly Item[], against: "own" | "right", errorDeg: number) {
  const hits = Object.fromEntries(ANGLE_ORDER.map((k) => [k, [0, 0, 0]]));
  let untestable = 0;
  const first: Count[] = [];
  const flagged: Count[] = [];
  for (const item of items) {
    const truth = item[against];
    const named: Count = { cls: item.cls, hits: 0, trials: 0 };
    const beyond: Count = { cls: item.cls, hits: 0, trials: 0 };
    first.push(named);
    flagged.push(beyond);
    const { ref, sections } = setUp(truth, item);
    for (const section of sections) {
      const own = item.player.filter(
        (s) => s.timeMs >= section.startMs && s.timeMs < section.endMs,
      );
      for (const key of ANGLE_ORDER) {
        for (const sign of [1, -1]) {
          const player = own.map((s) => ({
            timeMs: s.timeMs,
            angles: shifted(s.angles, key, sign * errorDeg),
          }));
          const s: SectionFeedback = analyzeRun(ref.frames, [section], player).sections[0]!;
          if (!s.joints[key]) {
            untestable++;
            continue;
          }
          const h = hits[key]!;
          h[0]! += s.ranked[0] === key ? 1 : 0;
          h[1]! += s.focus.includes(key) ? 1 : 0;
          h[2]!++;
          named.hits += s.ranked[0] === key ? 1 : 0;
          named.trials++;
          beyond.hits += s.focus.includes(key) ? 1 : 0;
          beyond.trials++;
        }
      }
    }
  }
  const total = (i: number) => Object.values(hits).reduce((n, h) => n + h[i]!, 0);
  return {
    namedFirst: share(first),
    flagged: share(flagged),
    trials: total(2),
    untestable,
    firstPerJoint: ANGLE_ORDER.map((k) => `${k} ${pct(hits[k]![0]!, hits[k]![2]!)}`).join(", "),
  };
}

/** Typical values and tolerances per joint from right pairs of the development mocap. */
function constants(items: readonly Item[]) {
  const sections = items.flatMap((i) => run(i.right, i)).filter((s) => s.status === "ok");
  const stats = {
    deviation: (j: JointFeedback) => j.deviationDeg,
    bias: (j: JointFeedback) => Math.abs(j.signedDeg),
  };
  const of = (stat: keyof typeof stats, k: AngleKey, q: number) =>
    quantile(
      sections.flatMap((s) => (s.joints[k] ? [stats[stat](s.joints[k])] : [])),
      q,
    );
  const names = ["deviation", "bias"] as const;
  const factor = quantile(
    sections.map((s) =>
      Math.max(
        ...s.ranked.flatMap((k) => names.map((n) => stats[n](s.joints[k]!) / of(n, k, 0.9))),
      ),
    ),
    0.9,
  );
  const both = (v: (k: AngleKey) => number) =>
    Object.fromEntries(ANGLE_ORDER.map((k) => [k, Math.round(v(k))]));
  return {
    sections: sections.length,
    factor,
    ...Object.fromEntries(
      names.flatMap((n) => [
        [`${n} typical`, both((k) => of(n, k, 0.5))],
        [`${n} tolerance`, both((k) => factor * of(n, k, 0.9))],
      ]),
    ),
  };
}

// ---- report ----

const show = (title: string, value: unknown) =>
  console.log(
    `\n## ${title}\n${JSON.stringify(value, (_, x) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : x), 1)}`,
  );

const allGenres = [...DEV_GENRES, ...TEST_GENRES];
if (calibrate) {
  show("constants (development mocap)", constants(mocapItems(DEV_GENRES)));
} else {
  const sets: [string, Item[]][] = final
    ? [
        ["mocap test (LO, MH, WA)", mocapItems(TEST_GENRES)],
        ["tracker test+fresh, all genres", trackerItems(["test", "fresh"], allGenres)],
        [
          "tracker test+fresh, genres unused for tolerances",
          trackerItems(["test", "fresh"], TEST_GENRES),
        ],
      ]
    : [
        ["mocap dev (HO, JB, LH)", mocapItems(DEV_GENRES)],
        ["tracker dev", trackerItems(["dev"], allGenres)],
      ];
  for (const [name, items] of sets) {
    // Every fourth mocap take is plenty for the injected errors.
    const some = items.length > 100 ? items.filter((_, i) => i % 4 === 0) : items;
    show(`${name}: right vs other choreography, AUC (${items.length} takes)`, separation(items));
    show(`${name}: false alarms`, falseAlarms(items));
    for (const error of ERRORS_DEG) {
      show(`${name}: injected ${error}°, another dancer`, injected(some, "right", error));
      show(`${name}: injected ${error}°, own mocap`, injected(some, "own", error));
    }
  }
}
