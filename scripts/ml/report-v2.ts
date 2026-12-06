// Test of round 2 on Pop and Street Jazz (run: `bun run ml-report-v2`). Needs selection.json and
// the scores of `train.py score-all --split test` for "final" (the 15 models of round 1) and "v2"
// (the seed models) under eval-results/ml/v2/model/. Writes eval-results/ml/v2/report-test.json.
// Options: --bootstrap=N (default 1000).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { b0Deviation, b1Deviation } from "./baselines.ts";
import { loadClips, root } from "./load.ts";
import { similarity } from "./metrics.ts";
import type { Pair } from "./pairs.ts";
import { FINAL_SEEDS, TEST_GENRES } from "./round2.ts";
import { compareNegatives, formatComparisons, goCriteria } from "./summary.ts";

const { values } = parseArgs({ options: { bootstrap: { type: "string" } } });
const iterations = Number(values.bootstrap ?? 1000);
const base = path.join(root, "eval-results/ml/v2");
const lines = (file: string) => readFileSync(path.join(base, file), "utf8").trim().split("\n");
const pairs = lines("pairs.jsonl")
  .map((l) => JSON.parse(l) as Pair)
  .filter((p) => p.split === "test");
const { bandMs } = JSON.parse(readFileSync(path.join(base, "selection.json"), "utf8")) as {
  bandMs: number;
};
const clips = new Map(
  loadClips("extra")
    .filter((c) => TEST_GENRES.includes(c.genre))
    .map((c) => [c.name, c]),
);
const get = (name: string) => clips.get(name)!;

/** One column per model, in the order of the run names. */
function columns(name: string): { runs: string[]; scores: number[][] } {
  const rows = lines(`model/${name}/test-all-scores.jsonl`).map(
    (l) => (JSON.parse(l) as { scores: Record<string, number> }).scores,
  );
  if (rows.length !== pairs.length)
    throw new Error(`${name}: ${rows.length} Scores für ${pairs.length} Paare`);
  const runs = Object.keys(rows[0]!).sort();
  return { runs, scores: runs.map((run) => rows.map((r) => r[run]!)) };
}
const final = columns("final");
const v2 = columns("v2");
const wanted = FINAL_SEEDS.map((s) => `full-${s}`);
if (final.runs.length !== 15 || v2.runs.join() !== wanted.join())
  throw new Error(`Unerwartete Modelle: final ${final.runs.length}, v2 ${v2.runs.join()}`);

const results = compareNegatives(
  pairs,
  {
    B0: pairs.map((p) => similarity(b0Deviation(get(p.ref), get(p.player), p))),
    B1: pairs.map((p) => similarity(b1Deviation(get(p.ref), get(p.player), p))),
    "B1*": pairs.map((p) => similarity(b1Deviation(get(p.ref), get(p.player), p, bandMs))),
    final: final.scores,
    // The model of round 2: mean similarity of the seeds. v2s16: its first seed alone.
    v2: pairs.map((_, i) => v2.scores.reduce((sum, c) => sum + c[i]!, 0) / v2.scores.length),
    v2s16: v2.scores[0]!,
  },
  [
    ["v2", "B0"],
    ["v2", "B1"],
    ["v2", "B1*"],
    ["v2", "final"],
    ["v2", "v2s16"],
    ["final", "B1*"],
  ],
  iterations,
);
console.log(
  `Test Runde 2: ${TEST_GENRES.join(" und ")}, ${pairs.length} Paare, B1* Band ${bandMs} ms ` +
    `(Fold 0 = ${TEST_GENRES[0]}, Fold 1 = ${TEST_GENRES[1]})`,
);
console.log(formatComparisons(results));
const criteria = goCriteria(results, "v2", ["B0", "B1", "B1*"]);
console.log("\nKriterien von v2 gegen die beste Baseline (4 folgt mit den echten Aufnahmen)");
for (const c of criteria)
  console.log(`  ${c.passed ? "erfüllt      " : "nicht erfüllt"}  ${c.name}: ${c.detail}`);
const gain = results.otherCh!.differences["v2-final"]!;
const replaces = gain.value > 0 && gain.low > 0;
console.log(
  `\nv2 − final: ${gain.value.toFixed(4)} [${gain.low.toFixed(4)}, ${gain.high.toFixed(4)}] → ` +
    (replaces ? "v2 ersetzt final" : "final bleibt"),
);
writeFileSync(
  path.join(base, "report-test.json"),
  JSON.stringify({ bandMs, iterations, results, criteria, replaces }, null, 2) + "\n",
);
