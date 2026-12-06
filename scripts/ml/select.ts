// Selection of round 2 on the leave-one-genre-out validation (run: `bun run ml-select`). Reads
// the training histories of the candidates (eval-results/ml/v2/model/<name>/val-G-0.json) and
// computes B0 and B1 at every band on the same validation pairs. Writes
// eval-results/ml/v2/selection.json. Never reads a test pair's score.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { BAND_CHOICES_MS, DTW_BAND_MS, b0Deviation, b1Deviation } from "./baselines.ts";
import { loadClips, root } from "./load.ts";
import { auc, similarity } from "./metrics.ts";
import type { Pair } from "./pairs.ts";
import { POOL_EXTRA, chooseCandidate, meanCurve, type EpochScore } from "./round2.ts";

const CANDIDATES = ["v2-a", "v2-b", "v2-c"];

const base = path.join(root, "eval-results/ml/v2");
const meta = JSON.parse(readFileSync(path.join(base, "features/meta.json"), "utf8")) as {
  genres: string[];
};
const validation = readFileSync(path.join(base, "pairs.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Pair)
  .filter((p) => p.split === "val");
const clips = new Map(
  [...loadClips("old"), ...loadClips("extra").filter((c) => POOL_EXTRA.includes(c.genre))].map(
    (c) => [c.name, c],
  ),
);

/** Mean over the held-out genres of the AUC "positive against `type`". */
function meanAuc(scores: readonly number[], type: "otherCh" | "shift"): number[] {
  return meta.genres.map((_, genre) => {
    const rows = validation.flatMap((p, i) =>
      p.dancerFold === genre && (p.type === "pos" || p.type === type)
        ? [{ run: "0-0", cls: p.cls, positive: p.type === "pos", score: scores[i]! }]
        : [],
    );
    return auc(rows)!;
  });
}
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const evaluate = (deviation: (p: Pair) => number | null) => {
  const scores = validation.map((p) => similarity(deviation(p)));
  const otherCh = meanAuc(scores, "otherCh");
  const shift = meanAuc(scores, "shift");
  return { otherCh: mean(otherCh), shift: mean(shift), perGenre: otherCh };
};
const get = (name: string) => clips.get(name)!;

const baselines: Record<string, ReturnType<typeof evaluate>> = {
  B0: evaluate((p) => b0Deviation(get(p.ref), get(p.player), p)),
};
for (const band of BAND_CHOICES_MS)
  baselines[`B1 ${band} ms`] = evaluate((p) => b1Deviation(get(p.ref), get(p.player), p, band));
// B1* = the band with the best main metric (the first on ties).
const bandMs = BAND_CHOICES_MS.reduce((a, b) =>
  baselines[`B1 ${b} ms`]!.otherCh > baselines[`B1 ${a} ms`]!.otherCh ? b : a,
);
const b1 = baselines[`B1 ${DTW_BAND_MS} ms`]!;

const curves: Record<string, EpochScore[]> = {};
const perGenre: Record<string, number[][]> = {};
for (const name of CANDIDATES) {
  const histories = meta.genres.map((_, genre) => {
    const file = path.join(base, "model", name, `val-${genre}-0.json`);
    return (JSON.parse(readFileSync(file, "utf8")) as { history: EpochScore[] }).history;
  });
  curves[name] = meanCurve(histories);
  perGenre[name] = histories.map((h) => h.map((e) => e.otherCh));
}
const { choices, winner } = chooseCandidate(curves, b1.shift);

const f3 = (v: number) => v.toFixed(3);
const genreLine = (values: readonly number[]) =>
  meta.genres.map((g, i) => `${g} ${f3(values[i]!)}`).join(" · ");
console.log("Validierung: je ein Genre draußen, Mittel über die Genres");
console.log("Methode        andere Choreo  ½ Beat   je Genre");
for (const [name, r] of Object.entries(baselines))
  console.log(
    `${name.padEnd(15)}${f3(r.otherCh).padStart(8)}${f3(r.shift).padStart(12)}   ${genreLine(r.perGenre)}`,
  );
for (const c of choices)
  console.log(
    `${c.name.padEnd(15)}${f3(c.best.otherCh).padStart(8)}${f3(c.best.shift).padStart(12)}   ` +
      `${genreLine(perGenre[c.name]!.map((h) => h[c.best.epoch - 1]!))}  (Epoche ${c.best.epoch}` +
      `${c.allowed ? "" : ", ½ Beat unter B1"})`,
  );
console.log("\nKurven (andere Choreo / ½ Beat je Epoche)");
for (const [name, curve] of Object.entries(curves))
  console.log(
    `${name}: ${curve.map((e) => `${e.epoch}:${f3(e.otherCh)}/${f3(e.shift)}`).join(" ")}`,
  );
console.log(`\nB1*: Band ${bandMs} ms`);
console.log(
  winner ? `Gewählt: ${winner.name}, ${winner.best.epoch} Epochen` : "Kein Kandidat zulässig",
);
writeFileSync(
  path.join(base, "selection.json"),
  JSON.stringify({ bandMs, baselines, curves, perGenre, choices, winner }, null, 2) + "\n",
);
