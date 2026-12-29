// The game's Scorer with and without the movement check (run:
// `bun scripts/tracker/compare-movement.ts`), with the criteria of
// docs/benchmark/preregistration-movement.md. Writes docs/benchmark/movement-check.json.
// Options: --bootstrap=N (default 1000).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { root } from "./data.ts";
import { stillName } from "./degrade.ts";
import { liveSamples, playThrough, referenceChoreo, type TimedAngles } from "./metrics.ts";
import { readRun, trackerSeries } from "./runs.ts";
import { bootstrap, type Take } from "./summary.ts";
import { loadTakes } from "./takes.ts";

const { values } = parseArgs({ options: { bootstrap: { type: "string" } } });
const iterations = Number(values.bootstrap ?? 1000);

interface Pair {
  still: TimedAngles[];
}
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function ratios(takes: readonly (Take & Pair)[], check: boolean) {
  const play = (t: Take, truth: TimedAngles[], player: TimedAngles[]) =>
    playThrough(referenceChoreo(truth, t.bpm, t.player.at(-1)!.timeMs), liveSamples(player), {
      movementCheck: check,
    }).ratio;
  return {
    still: mean(takes.map((t) => play(t, t.others[t.choreo]!, t.still))),
    right: mean(takes.map((t) => play(t, t.others[t.choreo]!, t.player))),
    own: mean(takes.map((t) => play(t, t.own, t.player))),
    wrong: mean(
      takes.flatMap((t) =>
        Object.keys(t.others)
          .filter((ch) => ch !== t.choreo)
          .map((ch) => play(t, t.others[ch]!, t.player)),
      ),
    ),
  };
}

const report: Record<string, unknown> = {};
for (const split of ["dev", "test", "fresh"] as const) {
  const takes = loadTakes(split, { view: "c01", model: "lite", degradation: null }).map((t) => {
    const run = readRun(stillName(t.clip));
    if (!run) throw new Error(`No standing-still run for ${t.clip}`);
    return { ...t, still: trackerSeries(run) };
  });
  const today = ratios(takes, false);
  const checked = ratios(takes, true);
  const change = Object.fromEntries(
    (["still", "right", "own", "wrong"] as const).map((key) => [
      key,
      bootstrap(
        takes,
        (sample) => {
          const s = sample as (Take & Pair)[];
          return ratios(s, true)[key] - ratios(s, false)[key];
        },
        iterations,
      ),
    ]),
  );
  const criteria = [
    checked.still <= 0.05 && change["still"]!.high < 0,
    change["right"]!.value >= -0.02,
    change["own"]!.value >= -0.01,
  ];
  report[split] = { clips: takes.length, today, checked, change, criteria };
}
const text = JSON.stringify(
  report,
  (_, v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v),
  2,
);
writeFileSync(path.join(root, "docs/benchmark/movement-check.json"), `${text}\n`);
console.log(text);
