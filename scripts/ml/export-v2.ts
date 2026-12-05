// Features of round 2 (Etappe 16b-v2, run: `bun run ml-export-v2`). Pool: the genres of
// Rohdaten/aist/ plus Break and Krump of Rohdaten/aist-extra/; new test: Pop and Street Jazz.
// Writes to eval-results/ml/v2/ in the layout of `ml-export` (round 1 stays untouched):
//   pairs.jsonl              leave-one-genre-out validation pairs, then the test pairs
//   features/run-G-0.i32     rows of the fold without pool genre G
//   features/run-full.i32    rows of the whole pool (final training)
// Rows have a seventh column: ref, pos, otherCh, shift, freestyle, mirror (-1 none), class.
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";

import { windowAngles } from "./baselines.ts";
import { clipFromTrack } from "./clips.ts";
import {
  ANGLE_ORDER,
  ANGLE_SCALE,
  MISSING_ANGLE,
  VARIANTS,
  WINDOW_VALUES,
  encodeWindow,
  mirrorNegative,
  windowIndex,
  windowTable,
} from "./features.ts";
import { loadTracks, root } from "./load.ts";
import { WINDOW_SAMPLES, rowsFor, unseenPairs } from "./pairs.ts";
import { FINAL_SEEDS, POOL_EXTRA, TEST_GENRES } from "./round2.ts";

const base = path.join(root, "eval-results/ml/v2");
const out = path.join(base, "features");
mkdirSync(out, { recursive: true });

const extra = loadTracks("extra").map((track) => ({ track, clip: clipFromTrack(track) }));
const old = loadTracks("old").map((track) => ({ track, clip: clipFromTrack(track) }));
const pool = [...old, ...extra.filter((e) => POOL_EXTRA.includes(e.clip.genre))];
const test = extra.filter((e) => TEST_GENRES.includes(e.clip.genre));
const poolClips = pool.map((e) => e.clip);
const testClips = test.map((e) => e.clip);
const byName = new Map([...poolClips, ...testClips].map((c) => [c.name, c]));
const genres = [...new Set(poolClips.map((c) => c.genre))].sort();
const classes = [
  ...new Set(poolClips.filter((c) => c.situation === "BM").map((c) => `${c.genre}-${c.ch}`)),
].sort();

// Rows per genre; a fold is the concatenation of the other genres.
const { windows, idOf } = windowIndex();
const rowsByGenre = new Map(
  genres.map((genre) => {
    const rows = rowsFor(
      poolClips.filter((c) => c.genre === genre).sort((a, b) => a.name.localeCompare(b.name)),
      "train-v2",
    );
    const table = rows.flatMap((r) => {
      const mirror = mirrorNegative(byName.get(r.pos.clip)!, r.pos);
      return [
        idOf(r.ref),
        idOf(r.pos),
        idOf(r.otherCh),
        idOf(r.shift),
        r.freestyle ? idOf(r.freestyle) : -1,
        mirror ? idOf(mirror) : -1,
        classes.indexOf(r.cls),
      ];
    });
    return [genre, table] as const;
  }),
);
const COLUMNS = 7;
const writeRows = (file: string, wanted: readonly string[]) => {
  const table = Int32Array.from(wanted.flatMap((g) => rowsByGenre.get(g)!));
  writeFileSync(path.join(out, file), table);
  return table.length / COLUMNS;
};
const runs: { run: string; rows: number; file: string; seed?: number; heldOut?: string }[] = [];
genres.forEach((heldOut, i) => {
  const file = `run-${i}-0.i32`;
  const rows = writeRows(
    file,
    genres.filter((g) => g !== heldOut),
  );
  runs.push({ run: `${i}-0`, rows, file, heldOut });
});
const fullRows = writeRows("run-full.i32", genres);
for (const seed of FINAL_SEEDS)
  runs.push({ run: `full-${seed}`, rows: fullRows, file: "run-full.i32", seed });
console.log(
  `Pool ${genres.join(", ")}: ${fullRows} Zeilen, ${windows.length} Fenster, ` +
    `${[...rowsByGenre.values()].flatMap((t) => t.filter((v, i) => i % COLUMNS === 5 && v >= 0)).length} ` +
    "mit gespiegeltem Negativ",
);

// Check the split on the real rows: no test genre anywhere, never the held-out genre in a fold.
for (const run of runs) {
  const rows = new Int32Array(readFileSync(path.join(out, run.file)).buffer.slice(0));
  const used = new Set<string>();
  rows.forEach((id, i) => {
    if (i % COLUMNS !== COLUMNS - 1 && id >= 0) used.add(byName.get(windows[id]!.clip)!.genre);
  });
  const forbidden = [...TEST_GENRES, ...(run.heldOut ? [run.heldOut] : [])];
  const leaked = forbidden.filter((g) => used.has(g));
  if (leaked.length) throw new Error(`${run.run}: ${leaked.join(", ")} in den Trainingszeilen`);
  if (rows.length !== run.rows * COLUMNS) throw new Error(`${run.run}: Zeilenzahl passt nicht`);
}
console.log(`Split geprüft: ${runs.length} Läufe ohne Testgenre und ohne das ausgelassene Genre`);

const table = windowTable(
  pool.map((e) => e.track),
  windows,
);
writeFileSync(path.join(out, "windows.i16"), table);
console.log(`windows.i16: ${(table.byteLength / 1e6).toFixed(0)} MB`);

const jsonl = (list: readonly unknown[]) => list.map((p) => JSON.stringify(p)).join("\n") + "\n";
const validation = unseenPairs(poolClips, "val");
const testPairs = unseenPairs(testClips, "test");
const pairs = [...validation, ...testPairs];
const text = jsonl(pairs);
writeFileSync(path.join(base, "pairs.jsonl"), text);
const file = openSync(path.join(out, "eval.i16"), "w");
const row = new Int16Array(2 * WINDOW_VALUES);
for (const p of pairs) {
  const w = windowAngles(byName.get(p.ref)!, byName.get(p.player)!, p);
  encodeWindow(w.target, row, 0);
  encodeWindow(w.player, row, WINDOW_VALUES);
  writeSync(file, row);
}
closeSync(file);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
console.log(`Validierung ${validation.length} Paare, Test ${testPairs.length} Paare`);
console.log(`Test-Paarliste sha256 ${sha(jsonl(testPairs))}`);

writeFileSync(
  path.join(out, "meta.json"),
  JSON.stringify(
    {
      angles: ANGLE_ORDER,
      angleScale: ANGLE_SCALE,
      missing: MISSING_ANGLE,
      samples: WINDOW_SAMPLES,
      variants: VARIANTS,
      columns: COLUMNS,
      windows: windows.length,
      genres,
      testGenres: [...TEST_GENRES].sort(),
      classes,
      runs,
      pairs: pairs.length,
      pairsSha256: sha(text),
      testPairsSha256: sha(jsonl(testPairs)),
    },
    null,
    2,
  ) + "\n",
);
console.log(`→ ${path.relative(root, out)}/`);
