// Feature export of the scoring model (Etappe 16b, run: `bun run ml-export`). Reads the AIST++
// pose tracks like `ml-bench` and writes to eval-results/ml/features/ (ignored by git):
//   meta.json         layout of the files below
//   windows.i16       training windows [window, variant, sample, angle]
//   run-D-C.i32       training rows of a run: ref, pos, otherCh, shift, freestyle (-1), class
//   eval.i16          [pair, 2 (target, player), sample, angle] for the pairs in pairs.jsonl
// pairs.jsonl (eval-results/ml/) is rewritten from the same code, its hash goes into meta.json.
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";

import { angleDiff } from "../../src/lib/angle.ts";
import { parsePoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { windowAngles } from "./baselines.ts";
import { clipFromTrack } from "./clips.ts";
import {
  ANGLE_ORDER,
  ANGLE_SCALE,
  MISSING_ANGLE,
  VARIANTS,
  WINDOW_VALUES,
  encodeWindow,
  sampleWindow,
  turnedClip,
  variantYaw,
  windowKey,
} from "./features.ts";
import {
  CH_FOLDS,
  DANCER_FOLDS,
  WINDOW_SAMPLES,
  buildPairs,
  trainRows,
  type WindowRef,
} from "./pairs.ts";

const root = path.resolve(import.meta.dirname, "../..");
const dir = path.resolve(root, process.env["DANCEBEAT_AIST_DIR"] ?? "Rohdaten/aist");
const base = path.join(root, "eval-results/ml");
const out = path.join(base, "features");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".posetrack.json"))
  .sort();
if (!files.length) {
  console.error(`Keine Pose-Spuren in ${dir} (DANCEBEAT_AIST_DIR setzen).`);
  process.exit(1);
}
const tracks = files.map((f) => parsePoseTrackFile(readFileSync(path.join(dir, f), "utf8")));
const clips = tracks.map(clipFromTrack);
const byName = new Map(clips.map((c) => [c.name, c]));
mkdirSync(out, { recursive: true });

// Training rows per run over one global window table.
const windows: WindowRef[] = [];
const ids = new Map<string, number>();
const idOf = (w: WindowRef) => {
  const key = windowKey(w);
  let id = ids.get(key);
  if (id === undefined) {
    id = windows.push(w) - 1;
    ids.set(key, id);
  }
  return id;
};
const classes = [
  ...new Set(clips.filter((c) => c.situation === "BM").map((c) => `${c.genre}-${c.ch}`)),
].sort();
const runs: { run: string; rows: number }[] = [];
for (let d = 0; d < DANCER_FOLDS; d++) {
  for (let c = 0; c < CH_FOLDS; c++) {
    const rows = trainRows(clips, d, c);
    const table = new Int32Array(
      rows.flatMap((r) => [
        idOf(r.ref),
        idOf(r.pos),
        idOf(r.otherCh),
        idOf(r.shift),
        r.freestyle ? idOf(r.freestyle) : -1,
        classes.indexOf(r.cls),
      ]),
    );
    writeFileSync(path.join(out, `run-${d}-${c}.i32`), table);
    runs.push({ run: `${d}-${c}`, rows: rows.length });
  }
}
console.log(
  `${runs.length} Läufe, ${Math.min(...runs.map((r) => r.rows))}–` +
    `${Math.max(...runs.map((r) => r.rows))} Trainingszeilen, ${windows.length} Fenster`,
);

// Window table, clip by clip and variant by variant, so only one turned clip is in memory.
const table = new Int16Array(windows.length * VARIANTS * WINDOW_VALUES);
const byClip = new Map<string, number[]>();
windows.forEach((w, i) => byClip.set(w.clip, [...(byClip.get(w.clip) ?? []), i]));
tracks.forEach((track, t) => {
  const name = clips[t]!.name;
  const mine = byClip.get(name);
  if (!mine) return;
  for (let v = 0; v < VARIANTS; v++) {
    const clip = turnedClip(track, variantYaw(name, v));
    for (const i of mine)
      encodeWindow(sampleWindow(clip, windows[i]!, v), table, (i * VARIANTS + v) * WINDOW_VALUES);
  }
});
writeFileSync(path.join(out, "windows.i16"), table);
console.log(`windows.i16: ${(table.byteLength / 1e6).toFixed(0)} MB`);
// Check of the augmentation: a few to a few tens of degrees, not about 0 and not about 180.
console.log("Mittlere Abweichung der Varianten vom sauberen Fenster:");
ANGLE_ORDER.forEach((key, k) => {
  let sum = 0;
  let n = 0;
  for (let w = 0; w < windows.length; w++) {
    for (let s = 0; s < WINDOW_SAMPLES; s++) {
      const at = s * ANGLE_ORDER.length + k;
      const clean = table[w * VARIANTS * WINDOW_VALUES + at]!;
      for (let v = 1; v < VARIANTS; v++) {
        const turned = table[(w * VARIANTS + v) * WINDOW_VALUES + at]!;
        if (clean === MISSING_ANGLE || turned === MISSING_ANGLE) continue;
        sum += Math.abs(angleDiff(turned / ANGLE_SCALE, clean / ANGLE_SCALE));
        n++;
      }
    }
  }
  console.log(`  ${key.padEnd(14)}${(sum / n).toFixed(1)}°`);
});

// Validation and test pairs, in the order of pairs.jsonl.
const pairs = buildPairs(clips);
const jsonl = pairs.map((p) => JSON.stringify(p)).join("\n") + "\n";
writeFileSync(path.join(base, "pairs.jsonl"), jsonl);
const file = openSync(path.join(out, "eval.i16"), "w");
const row = new Int16Array(2 * WINDOW_VALUES);
for (const p of pairs) {
  const w = windowAngles(byName.get(p.ref)!, byName.get(p.player)!, p);
  encodeWindow(w.target, row, 0);
  encodeWindow(w.player, row, WINDOW_VALUES);
  writeSync(file, row);
}
closeSync(file);
console.log(`eval.i16: ${pairs.length} Paare`);

writeFileSync(
  path.join(out, "meta.json"),
  JSON.stringify(
    {
      angles: ANGLE_ORDER,
      angleScale: ANGLE_SCALE,
      missing: MISSING_ANGLE,
      samples: WINDOW_SAMPLES,
      variants: VARIANTS,
      windows: windows.length,
      classes,
      runs,
      pairs: pairs.length,
      pairsSha256: createHash("sha256").update(jsonl).digest("hex"),
    },
    null,
    2,
  ) + "\n",
);
console.log(`→ ${path.relative(root, out)}/`);
