// Compares a trained model with the baselines (Etappe 16b, run: `bun run ml-report --name=base`).
// Reads eval-results/ml/pairs.jsonl and the model scores of `train.py score`
// (eval-results/ml/model/<name>/<split>-scores.jsonl); the baselines are computed here from the
// same pairs. Options: --split=val|test (default val), --bootstrap=N (default 1000),
// --compare=other (a second model, e.g. an ablation). The go criteria are printed for the test
// split only. Writes report-<split>.json next to the scores.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { parsePoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { BASELINES, type BaselineName } from "./baselines.ts";
import { clipFromTrack, type Clip } from "./clips.ts";
import { similarity } from "./metrics.ts";
import type { Pair } from "./pairs.ts";
import { compareNegatives, formatComparisons, goCriteria } from "./summary.ts";

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    compare: { type: "string", multiple: true },
    split: { type: "string" },
    bootstrap: { type: "string" },
  },
});
const split = values.split ?? "val";
const iterations = Number(values.bootstrap ?? 1000);
if (!values.name || (split !== "val" && split !== "test") || !(iterations >= 1)) {
  console.error(
    "Aufruf: bun run ml-report --name=<Modell> [--split=val|test] [--compare=<Modell>]",
  );
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "../..");
const base = path.join(root, "eval-results/ml");
const dir = path.resolve(root, process.env["DANCEBEAT_AIST_DIR"] ?? "Rohdaten/aist");
const lines = (file: string) => readFileSync(file, "utf8").trim().split("\n");
const all = lines(path.join(base, "pairs.jsonl")).map((l) => JSON.parse(l) as Pair);
const pairs = all.filter((p) => p.split === split);

const names = [values.name, ...(values.compare ?? [])];
const columns = names.map((name) => {
  const rows = lines(path.join(base, "model", name, `${split}-scores.jsonl`)).map(
    (l) => (JSON.parse(l) as { score: number | null }).score,
  );
  if (rows.length !== pairs.length)
    throw new Error(`${name}: ${rows.length} Scores für ${pairs.length} Paare`);
  return rows;
});
// Runs without model scores (partial training) are left out for every method.
const used = pairs.map((_, i) => columns.every((c) => c[i] != null));
const kept = pairs.filter((_, i) => used[i]);
if (split === "test" && kept.length !== pairs.length) throw new Error("Test ist unvollständig");

const clips = new Map<string, Clip>();
const clip = (name: string) => {
  let c = clips.get(name);
  if (!c) {
    const file = path.join(dir, `${name}.posetrack.json`);
    c = clipFromTrack(parsePoseTrackFile(readFileSync(file, "utf8")));
    clips.set(name, c);
  }
  return c;
};
const scores: Record<string, number[]> = {};
for (const b of Object.keys(BASELINES) as BaselineName[])
  scores[b] = kept.map((p) => similarity(BASELINES[b](clip(p.ref), clip(p.player), p)));
const label = (i: number) => (i === 0 ? "M" : names[i]!);
columns.forEach((c, i) => {
  scores[label(i)] = c.filter((_, k) => used[k]) as number[];
});

const results = compareNegatives(
  kept,
  scores,
  [["B1", "B0"], ["M", "B0"], ["M", "B1"], ...names.slice(1).map((n) => ["M", n] as const)],
  iterations,
);
const runs = new Set(kept.map((p) => `${p.dancerFold}-${p.chFold}`)).size;
console.log(`M = ${values.name}, ${split === "test" ? "Test" : "Validierung"}, ${runs} Läufe`);
console.log(formatComparisons(results));
const criteria = split === "test" ? goCriteria(results, "M", ["B0", "B1"]) : null;
if (criteria) {
  console.log("\nGo-Kriterien (4 folgt mit den echten Aufnahmen in 16c)");
  for (const c of criteria)
    console.log(`  ${c.passed ? "erfüllt      " : "nicht erfüllt"}  ${c.name}: ${c.detail}`);
}
writeFileSync(
  path.join(base, "model", values.name, `report-${split}.json`),
  JSON.stringify({ names, split, iterations, runs, results, criteria }, null, 2) + "\n",
);
