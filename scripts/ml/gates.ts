// Data gate of the new AIST++ genres (Etappe 16b-v2, run: `bun run ml-gates`). Reads
// Rohdaten/aist-extra/ (or $DANCEBEAT_AIST_EXTRA_DIR) and, for comparison, Rohdaten/aist/.
// --warnings=GENRE:N,… gives the number of conversion warnings per genre (aist-track output).
// Writes eval-results/ml/v2/gates.json.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { GATE, genreGate } from "./alignment.ts";
import { loadClips, root } from "./load.ts";

const { values } = parseArgs({ options: { warnings: { type: "string" } } });
const warnings = new Map(
  (values.warnings ?? "")
    .split(",")
    .filter(Boolean)
    .map((w) => {
      const [genre, n] = w.split(":");
      return [genre!, Number(n)] as const;
    }),
);

const clips = [...loadClips("old"), ...loadClips("extra")];
const genres = [...new Set(clips.map((c) => c.genre))].sort();
const results = genres.map((genre) => {
  const mine = clips.filter((c) => c.genre === genre);
  return genreGate(mine, (warnings.get(genre) ?? 0) / mine.length);
});
console.log(
  `Grenzen: ${GATE.beats} Beats, Warnungen ≤ ${100 * GATE.warningShare} %, ohne Pose ≤ ` +
    `${100 * GATE.emptyShare} %, gleiche Choreografie ≥ ${GATE.labelGapDeg}° näher`,
);
console.log("Genre Basic Free Tänzer 16 Beats ohne Pose gleich  andere  Abstand  Ergebnis");
for (const g of results)
  console.log(
    `${g.genre.padEnd(6)}${String(g.basicClips).padStart(5)}${String(g.freestyleClips).padStart(5)}` +
      `${String(g.dancers).padStart(7)}${(100 * g.fullLength).toFixed(0).padStart(7)} %` +
      `${(100 * g.empty).toFixed(2).padStart(8)} %${g.sameCh.toFixed(1).padStart(7)}°` +
      `${g.otherCh.toFixed(1).padStart(7)}°${(g.otherCh - g.sameCh).toFixed(1).padStart(8)}°  ` +
      (g.passed ? "besteht" : "FÄLLT DURCH"),
  );
const out = path.join(root, "eval-results/ml/v2");
mkdirSync(out, { recursive: true });
writeFileSync(
  path.join(out, "gates.json"),
  JSON.stringify({ gate: GATE, warnings: Object.fromEntries(warnings), results }, null, 2) + "\n",
);
