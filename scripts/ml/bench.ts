// Scoring benchmark (Etappe 16a, run: `bun run ml-bench`). Reads the AIST++ pose tracks from
// $DANCEBEAT_AIST_DIR (default Rohdaten/aist/, third-party data, ignored by git; made with
// `bun run aist-track`), checks the beat alignment, builds the test and validation pairs and
// scores the test pairs with the baselines B0 and B1. Writes pairs.jsonl, scores.jsonl (one line
// per test pair, same order as the test pairs), alignment.json and metrics.json to --out (default
// eval-results/ml/). Options: --bootstrap=N (default 1000), --skip-alignment, --out=dir.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { parsePoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { alignmentReport, beatClip } from "./alignment.ts";
import { BASELINES, type BaselineName } from "./baselines.ts";
import { clipFromTrack, type Clip } from "./clips.ts";
import { compare, similarity, type Comparison, type ScoredRow } from "./metrics.ts";
import { buildPairs, type PairType } from "./pairs.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    bootstrap: { type: "string" },
    "skip-alignment": { type: "boolean" },
  },
});

const root = path.resolve(import.meta.dirname, "../..");
const dir = path.resolve(root, process.env["DANCEBEAT_AIST_DIR"] ?? "Rohdaten/aist");
const out = path.resolve(root, values.out ?? "eval-results/ml");
const iterations = Number(values.bootstrap ?? 1000);
if (!Number.isInteger(iterations) || iterations < 1) {
  console.error("--bootstrap erwartet eine positive ganze Zahl");
  process.exit(1);
}

let files: string[] = [];
try {
  files = readdirSync(dir)
    .filter((f) => f.endsWith(".posetrack.json"))
    .sort();
} catch {
  // handled below
}
if (!files.length) {
  console.error(`Keine Pose-Spuren in ${dir} (DANCEBEAT_AIST_DIR setzen).`);
  process.exit(1);
}
const clips: Clip[] = files.map((f) =>
  clipFromTrack(parsePoseTrackFile(readFileSync(path.join(dir, f), "utf8"))),
);
const byName = new Map(clips.map((c) => [c.name, c]));
const basic = clips.filter((c) => c.situation === "BM");
console.log(`${clips.length} Clips (${basic.length} Basic) aus ${path.relative(root, dir)}`);
mkdirSync(out, { recursive: true });
const write = (name: string, text: string) => writeFileSync(path.join(out, name), text);
const f3 = (v: number) => v.toFixed(3);
const f1 = (v: number) => v.toFixed(1);
const pct = (v: number) => `${(100 * v).toFixed(0)} %`;

if (!values["skip-alignment"]) {
  const a = alignmentReport(basic.map(beatClip));
  write("alignment.json", JSON.stringify(a, null, 2) + "\n");
  console.log("\nAusrichtung (ganze Basic-Clips, 4 Proben je Beat)");
  console.log(`  Länge in Beats: ${JSON.stringify(a.lengths)}`);
  console.log(
    `  Median Abweichung: gleicher Tänzer, gleiche Choreo ${f1(a.medians.sameDancerSameCh)}° · ` +
      `anderer Tänzer, gleiche ${f1(a.medians.otherDancerSameCh)}° · ` +
      `anderer Tänzer, andere ${f1(a.medians.otherDancerOtherCh)}°`,
  );
  console.log(
    `  AUC zwischen Tänzern: gleiche Musik ${f3(a.aucSameMusic)} · andere ${f3(a.aucOtherMusic)}`,
  );
  console.log(
    `  Spiegeln hilft (> 3°): gleiche Choreo ${pct(a.mirrorHelps.sameCh)} · ` +
      `andere ${pct(a.mirrorHelps.otherCh)}`,
  );
  console.log(
    "  Clip gegen sich selbst, um n Beats versetzt: " +
      Object.entries(a.selfSimilarity)
        .sort(([x], [y]) => Number(x) - Number(y))
        .map(([beats, v]) => `${beats}: ${f1(v)}°`)
        .join(" · "),
  );
  for (const c of a.offsetCheck)
    console.log(
      `  Versatz-Kreuzprobe ${c.limbs === "arms" ? "Arme" : "Beine"}: AUC ${f3(c.unshifted)} → ` +
        `${f3(c.shiftedByOther)} mit Versatz aus der anderen Gliedergruppe`,
    );
  console.log(
    `  Arm- und Bein-Versatz einig (¼ Beat): ${pct(a.offsetAgreement)} der Clips mit Versatz`,
  );
}

const pairs = buildPairs(clips);
write("pairs.jsonl", pairs.map((p) => JSON.stringify(p)).join("\n") + "\n");
const test = pairs.filter((p) => p.split === "test");
console.log(`\n${pairs.length} Paare, davon ${test.length} Test`);

const names = Object.keys(BASELINES) as BaselineName[];
const scores = test.map((p) => {
  const ref = byName.get(p.ref)!;
  const player = byName.get(p.player)!;
  return Object.fromEntries(names.map((n) => [n, BASELINES[n](ref, player, p)])) as Record<
    BaselineName,
    number | null
  >;
});
write("scores.jsonl", scores.map((s) => JSON.stringify(s)).join("\n") + "\n");

const nullShare = Object.fromEntries(
  names.map((n) => [n, scores.filter((s) => s[n] == null).length / scores.length]),
);
const negatives: { type: PairType; label: string }[] = [
  { type: "otherCh", label: "andere Choreografie (Hauptmetrik)" },
  { type: "shift", label: "½ Beat versetzt" },
  { type: "freestyle", label: "Freestyle" },
  { type: "mirror", label: "gespiegelt (Diagnose)" },
];
const results: Partial<Record<PairType, Comparison>> = {};
for (const { type, label } of negatives) {
  const rows = (name: BaselineName): ScoredRow[] =>
    test.flatMap((p, i) =>
      p.type === "pos" || p.type === type
        ? [
            {
              run: `${p.dancerFold}-${p.chFold}`,
              cls: p.cls,
              positive: p.type === "pos",
              score: similarity(scores[i]![name]),
            },
          ]
        : [],
    );
  const c = compare(Object.fromEntries(names.map((n) => [n, rows(n)])), [["B1", "B0"]], {
    iterations,
    seed: 16,
  });
  results[type] = c;
  console.log(`\nAUC im Takt gegen ${label}`);
  for (const n of names) {
    const m = c.methods[n]!;
    const folds = Object.entries(c.folds[n]!)
      .map(([f, v]) => `Fold ${f}: ${f3(v)}`)
      .join(" · ");
    console.log(`  ${n}     ${f3(m.value)}  [${f3(m.low)}, ${f3(m.high)}]   ${folds}`);
  }
  const d = c.differences["B1-B0"]!;
  console.log(`  B1−B0  ${f3(d.value)}  [${f3(d.low)}, ${f3(d.high)}]`);
}
console.log(
  `\nNicht bewertbar: ${names.map((n) => `${n} ${(100 * nullShare[n]!).toFixed(2)} %`).join(" · ")}`,
);
write(
  "metrics.json",
  JSON.stringify(
    { clips: clips.length, testPairs: test.length, iterations, nullShare, results },
    null,
    2,
  ) + "\n",
);
console.log(`→ ${path.relative(root, out)}/`);
