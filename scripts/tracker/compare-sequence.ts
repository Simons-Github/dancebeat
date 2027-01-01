// Sequence matching for imported moves against today's pose rule, both with the movement check (run:
// `bun scripts/tracker/compare-sequence.ts`), with the criteria of
// docs/benchmark/preregistration-sequence.md. Writes docs/benchmark/sequence.json.
// Options: --bootstrap=N (default 2000), --split=dev|test|fresh (that split only, writes nothing).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { seededRandom } from "../../src/lib/random.ts";
import type { BenchClip } from "./data.ts";
import { root } from "./data.ts";
import { stillName } from "./degrade.ts";
import {
  liveSamples,
  playThrough,
  quantile,
  referenceChoreo,
  type TimedAngles,
} from "./metrics.ts";
import { readRun, trackerSeries } from "./runs.ts";
import type { Take } from "./summary.ts";
import { loadTakes } from "./takes.ts";

const { values } = parseArgs({
  options: { bootstrap: { type: "string" }, split: { type: "string" } },
});
const iterations = Number(values.bootstrap ?? 2000);
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

const KEYS = ["right", "wrong", "late", "own", "still"] as const;
type Ratios = Record<(typeof KEYS)[number], number>;

/** Accuracy ratios of one clip; "late": the right choreography, danced half a beat late. */
function ratios(take: Take, still: TimedAngles[], sequence: boolean): Ratios {
  const play = (truth: TimedAngles[], player: TimedAngles[], lateMs = 0) => {
    const ref = referenceChoreo(truth, take.bpm, take.player.at(-1)!.timeMs);
    const moves = ref.moves.map((m) => ({ ...m, iconId: "video" }));
    const samples = liveSamples(player).map((s) => ({ ...s, timeMs: s.timeMs + lateMs }));
    return playThrough({ ...ref, moves }, samples, { movementCheck: true, sequence }).ratio;
  };
  const right = take.others[take.choreo]!;
  const wrong = Object.keys(take.others).filter((ch) => ch !== take.choreo);
  return {
    right: play(right, take.player),
    wrong: mean(wrong.map((ch) => play(take.others[ch]!, take.player))),
    late: play(right, take.player, 30_000 / take.bpm),
    own: play(take.own, take.player),
    still: play(right, still),
  };
}

interface Row {
  genre: string;
  pose: Ratios;
  sequence: Ratios;
}

function interval(rows: readonly Row[], stat: (r: Row) => number) {
  const random = seededRandom(1);
  const genres = [...new Set(rows.map((r) => r.genre))].map((g) =>
    rows.filter((r) => r.genre === g).map(stat),
  );
  const drawn = Array.from({ length: iterations }, () =>
    mean(genres.flatMap((own) => own.map(() => own[Math.floor(random() * own.length)]!))),
  );
  return { value: mean(rows.map(stat)), low: quantile(drawn, 0.025), high: quantile(drawn, 0.975) };
}

function compareSplit(split: BenchClip["split"]) {
  const rows = loadTakes(split, { view: "c01", model: "lite", degradation: null }).map((t): Row => {
    const run = readRun(stillName(t.clip));
    if (!run) throw new Error(`No standing-still run for ${t.clip}`);
    const still = trackerSeries(run);
    return { genre: t.genre, pose: ratios(t, still, false), sequence: ratios(t, still, true) };
  });
  const summary = (rule: "pose" | "sequence") =>
    Object.fromEntries(KEYS.map((k) => [k, mean(rows.map((r) => r[rule][k]))])) as Ratios;
  const pose = summary("pose");
  const sequence = summary("sequence");
  const gain = (of: (r: Ratios) => number) => interval(rows, (r) => of(r.sequence) - of(r.pose));
  const change = {
    gapWrong: gain((r) => r.right - r.wrong),
    gapLate: gain((r) => r.right - r.late),
    right: gain((r) => r.right),
    still: gain((r) => r.still),
  };
  const criteria = [
    change.gapWrong.value > 0 && change.gapLate.value > 0,
    change.right.value >= -0.03,
    sequence.own >= 0.95,
    change.still.value <= 0.03,
  ];
  return { clips: rows.length, pose, sequence, change, criteria };
}

const toText = (v: unknown) =>
  JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x * 1e4) / 1e4 : x), 2);
if (values.split) {
  console.log(toText(compareSplit(values.split as BenchClip["split"])));
} else {
  const report = Object.fromEntries(
    (["dev", "test", "fresh"] as const).map((s) => [s, compareSplit(s)]),
  );
  writeFileSync(path.join(root, "docs/benchmark/sequence.json"), `${toText(report)}\n`);
  console.log(toText(report));
}
