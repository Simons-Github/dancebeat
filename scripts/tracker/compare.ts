// Today's scoring rule against sequence matching on the tracker runs (run:
// `bun scripts/tracker/compare.ts`), with the criteria of docs/benchmark/preregistration.md.
// Writes docs/benchmark/scoring-change.json. Options: --bootstrap=N (default 1000).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { root } from "./data.ts";
import { bootstrap, type Take } from "./summary.ts";
import { loadTakes } from "./takes.ts";
import {
  CANDIDATE,
  TODAY,
  evaluate,
  standStill,
  type Rule,
  type VariantResult,
} from "./variants.ts";

const { values } = parseArgs({ options: { bootstrap: { type: "string" } } });
const iterations = Number(values.bootstrap ?? 1000);
const front = { view: "c01", model: "lite", degradation: null } as const;

const report: Record<string, unknown> = {};
for (const split of ["dev", "test"] as const) {
  const takes = loadTakes(split, front);
  const score = (t: readonly Take[], rule: Rule) => evaluate(t, rule);
  const today = score(takes, TODAY);
  const candidate = score(takes, CANDIDATE);
  const gain = (key: (r: VariantResult) => number) =>
    bootstrap(takes, (t) => key(score(t, CANDIDATE)) - key(score(t, TODAY)), iterations);
  const differences = {
    aucChoreo: gain((r) => r.aucChoreo),
    aucTiming: gain((r) => r.aucTiming),
    gap: gain((r) => r.right - r.wrong),
    right: gain((r) => r.right),
  };
  const criteria = [
    differences.aucChoreo.low > 0,
    differences.aucTiming.low > 0,
    differences.gap.low > 0,
    differences.right.value >= -0.03,
    candidate.own >= 0.95,
  ];
  const still = {
    today: evaluate(standStill(takes), TODAY),
    candidate: evaluate(standStill(takes), CANDIDATE),
  };
  report[split] = { clips: takes.length, today, candidate, differences, criteria, still };
}
const text = JSON.stringify(
  report,
  (_, v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v),
  2,
);
writeFileSync(path.join(root, "docs/benchmark/scoring-change.json"), `${text}\n`);
console.log(text);
