// Sequence matching for imported moves against the pose rule on motion capture of two genres, both
// with the movement check, through the game's Scorer (run: `bun scripts/ml/compare-sequence.ts`).
// Criteria: docs/benchmark/preregistration-sequence.md. Writes docs/benchmark/sequence-mocap.json.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { parsePoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { seededRandom } from "../../src/lib/random.ts";
import { playThrough, quantile, referenceChoreo } from "../tracker/metrics.ts";
import { anglesAt, beatMs, clipFromTrack, type Clip } from "./clips.ts";
import { root, trackDir } from "./load.ts";
import { SAMPLE_MS, playerTime, unseenPairs } from "./pairs.ts";
import { TEST_GENRES } from "./round2.ts";

const ITERATIONS = 2000;
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

// Only the files of the two genres are read.
const dir = trackDir("extra");
const clips = readdirSync(dir)
  .filter((f) => TEST_GENRES.some((g) => f.startsWith(`g${g}_`)) && f.endsWith(".posetrack.json"))
  .sort()
  .map((f) => clipFromTrack(parsePoseTrackFile(readFileSync(path.join(dir, f), "utf8"))));
if (!clips.length) throw new Error(`No pose tracks of ${TEST_GENRES.join(", ")} in ${dir}`);
const byName = new Map(clips.map((c) => [c.name, c]));

/** Accuracy ratio of a whole clip, on the reference's tempo. */
function play(ref: Clip, player: Clip, lateMs: number, sequence: boolean) {
  const endMs = Math.min(ref.durationMs, 16 * beatMs(ref));
  const choreo = referenceChoreo(ref.frames, ref.bpm, endMs);
  const moves = choreo.moves.map((m) => ({ ...m, iconId: "video" }));
  const samples = [];
  for (let t = 0; t <= endMs; t += SAMPLE_MS) {
    const at = playerTime(ref, player, -lateMs, t);
    if (at < 0 || at > player.durationMs) continue;
    samples.push({ timeMs: t, angles: anglesAt(player, at) });
  }
  return playThrough({ ...choreo, moves }, samples, { movementCheck: true, sequence }).ratio;
}

// One row per player clip and reference clip of the round 2 test pairs.
const rows = new Map<string, { cls: string; ref: Clip; player: Clip; other: Clip }>();
let open: { key: string; cls: string; ref: Clip; player: Clip } | null = null;
for (const p of unseenPairs(clips, "test")) {
  if (p.type === "pos") {
    const key = `${p.ref}|${p.player}`;
    open = { key, cls: p.cls, ref: byName.get(p.ref)!, player: byName.get(p.player)! };
  } else if (p.type === "otherCh" && open && !rows.has(open.key)) {
    rows.set(open.key, { ...open, other: byName.get(p.player)! });
  }
}
const scored = [...rows.values()].map(({ cls, ref, player, other }) => {
  const rule = (sequence: boolean) => ({
    right: play(ref, player, 0, sequence),
    wrong: play(ref, other, 0, sequence),
    late: play(ref, player, beatMs(ref) / 2, sequence),
  });
  return { cls, pose: rule(false), sequence: rule(true) };
});
type Ratios = (typeof scored)[number]["pose"];

function gain(of: (r: Ratios) => number) {
  const diff = scored.map((r) => ({ cls: r.cls, d: of(r.sequence) - of(r.pose) }));
  const classes = [...new Set(diff.map((r) => r.cls))]
    .sort()
    .map((c) => diff.filter((r) => r.cls === c).map((r) => r.d));
  const random = seededRandom(1);
  const drawn = Array.from({ length: ITERATIONS }, () =>
    mean(classes.flatMap(() => classes[Math.floor(random() * classes.length)]!)),
  );
  return {
    value: mean(diff.map((r) => r.d)),
    low: quantile(drawn, 0.025),
    high: quantile(drawn, 0.975),
  };
}
const summary = (rule: "pose" | "sequence") => ({
  right: mean(scored.map((r) => r[rule].right)),
  wrong: mean(scored.map((r) => r[rule].wrong)),
  late: mean(scored.map((r) => r[rule].late)),
});
const change = {
  gapWrong: gain((r) => r.right - r.wrong),
  gapLate: gain((r) => r.right - r.late),
  right: gain((r) => r.right),
};
const report = {
  genres: [...TEST_GENRES],
  classes: new Set(scored.map((r) => r.cls)).size,
  pairs: scored.length,
  pose: summary("pose"),
  sequence: summary("sequence"),
  change,
  criteria: [change.gapWrong.low > 0, change.gapLate.low > 0, change.right.value >= -0.03],
};
const text = JSON.stringify(
  report,
  (_, v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v),
  2,
);
writeFileSync(path.join(root, "docs/benchmark/sequence-mocap.json"), `${text}\n`);
console.log(text);
