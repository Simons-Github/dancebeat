// Report of the tracker bench (run: `bun scripts/tracker/report.ts`). Reads the runs made with
// run.ts and writes the summary numbers to docs/benchmark/results.json (committed; no landmarks,
// no third-party data). Options: --bootstrap=N (default 1000), --out=file.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { CLIPS, root, type View } from "./data.ts";
import { DEGRADATIONS, runName } from "./degrade.ts";
import { quantile } from "./metrics.ts";
import { readRun } from "./runs.ts";
import {
  asMocap,
  bootstrap,
  choreoAuc,
  ratioAgainstOwn,
  summarize,
  type Summary,
  type Take,
} from "./summary.ts";
import { loadTakes, type Condition } from "./takes.ts";

const { values } = parseArgs({
  options: { bootstrap: { type: "string" }, out: { type: "string" } },
});
const iterations = Number(values.bootstrap ?? 1000);
const out = path.resolve(root, values.out ?? "docs/benchmark/results.json");

const front: Condition = { view: "c01", model: "lite", degradation: null };
const sideClips = new Set(CLIPS.filter((c) => c.views.length > 1).map((c) => c.clip));
const conditions: Record<string, { split: "dev" | "test"; takes: Take[] }> = {};
function add(name: string, split: "dev" | "test", c: Condition, only?: (clip: string) => boolean) {
  const takes = loadTakes(split, c, only);
  if (!takes.length) throw new Error(`No runs for ${name}`);
  conditions[name] = { split, takes };
}
for (const split of ["dev", "test"] as const) {
  add(`${split}/front-lite`, split, front);
  add(`${split}/front-full`, split, { ...front, model: "full" });
}
conditions["test/mocap"] = { split: "test", takes: asMocap(conditions["test/front-lite"]!.takes) };
for (const view of ["c01", "c02", "c09"] satisfies View[])
  add(`test-views/${view}`, "test", { ...front, view }, (c) => sideClips.has(c));
for (const kind of Object.keys(DEGRADATIONS))
  add(`test/${kind}`, "test", { ...front, degradation: kind });

const summaries: Record<string, Summary> = {};
for (const [name, { takes }] of Object.entries(conditions)) summaries[name] = summarize(takes);

const test = conditions["test/front-lite"]!.takes;
const intervals = {
  ratioOwn: bootstrap(test, ratioAgainstOwn, iterations),
  auc: bootstrap(test, choreoAuc, iterations),
  aucMocap: bootstrap(conditions["test/mocap"]!.takes, choreoAuc, iterations),
};

const latency: Record<string, { median: number; p95: number; calls: number; renderer: string }> =
  {};
for (const [name, model, suffix] of [
  ["lite GPU", "lite", ""],
  ["full GPU", "full", ""],
  ["lite CPU", "lite", ".cpu"],
  ["full CPU", "full", ".cpu"],
] as const) {
  const runs = CLIPS.filter((c) => c.split !== "fresh").flatMap(
    (c) => readRun(`${runName(c.clip, "c01", model)}${suffix}`) ?? [],
  );
  // The first calls of a video include warm-up.
  const ms = runs.flatMap((r) => r.detectMs.slice(5));
  latency[name] = {
    median: quantile(ms, 0.5),
    p95: quantile(ms, 0.95),
    calls: ms.length,
    renderer: runs[0]?.renderer ?? "none",
  };
}

const round = (_: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ summaries, intervals, latency, iterations }, round, 2)}\n`);

const pct = (v: number) => `${(100 * v).toFixed(0)}%`;
console.log(
  "condition            clips  med°   p90°  miss | own: PERF SUPER GOOD  OK   X  ratio stars | other ratio  wrong  AUC",
);
for (const [name, s] of Object.entries(summaries)) {
  const share = Object.values(s.own.share).map((v) => pct(v).padStart(5));
  console.log(
    `${name.padEnd(20)}${String(s.clips).padStart(6)}${s.median.toFixed(1).padStart(6)}${s.p90.toFixed(1).padStart(7)}${pct(s.missing).padStart(6)} |    ${share.join("")}${s.own.ratio.toFixed(3).padStart(7)}${s.own.stars.toFixed(1).padStart(6)} |      ${s.otherDancer.ratio.toFixed(3)}  ${s.wrongChoreoRatio.toFixed(3)}  ${s.auc.toFixed(3)}`,
  );
}
console.log("\njoint            median°   p90°   bias°  missing (test, front, lite)");
for (const [joint, j] of Object.entries(summaries["test/front-lite"]!.joints))
  console.log(
    `${joint.padEnd(16)}${j.median.toFixed(1).padStart(8)}${j.p90.toFixed(1).padStart(7)}${j.bias.toFixed(1).padStart(8)}${pct(j.missing).padStart(9)}`,
  );
console.log("\nintervals", JSON.stringify(intervals, round));
console.log("latency", JSON.stringify(latency, round, 1));
