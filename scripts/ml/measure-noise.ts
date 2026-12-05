// Augmentation strength of the scoring model (Etappe 16b, run: `bun run ml-noise`): compares real
// MediaPipe tracks (*.posetrack.json in $DANCEBEAT_POSETRACK_DIR, default Rohdaten/) with the
// AIST++ tracks ($DANCEBEAT_AIST_DIR). Prints per joint pair the extra angle jitter and the share
// of missing angles; the constants in scripts/ml/train.py are these numbers.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { parsePoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { computeAngles } from "../../src/lib/pose.ts";
import { ANGLE_ORDER } from "./features.ts";
import { excessNoiseDeg, trackStats } from "./noise.ts";

const root = path.resolve(import.meta.dirname, "../..");
const load = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".posetrack.json"))
    .sort()
    .map((f) => {
      const { track } = parsePoseTrackFile(readFileSync(path.join(dir, f), "utf8"));
      const frames = track.samples.map((s) => ({
        timeMs: s.timeMs,
        landmarks: [],
        angles: s.landmarks ? computeAngles(s.landmarks, { aspect: track.aspect }) : {},
      }));
      return { frames };
    });
const real = load(path.resolve(root, process.env["DANCEBEAT_POSETRACK_DIR"] ?? "Rohdaten"));
const mocap = load(path.resolve(root, process.env["DANCEBEAT_AIST_DIR"] ?? "Rohdaten/aist"));
if (!real.length || !mocap.length) {
  console.error("Echte Spuren oder AIST-Spuren fehlen.");
  process.exit(1);
}
const m = trackStats(mocap);
// Every real track counts the same, whatever its length.
const r = real.map((t) => trackStats([t]));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

console.log(`${real.length} echte Spuren, ${mocap.length} Mocap-Spuren`);
console.log(`Proben ohne Pose: ${(100 * mean(r.map((t) => t.empty))).toFixed(1)} %`);
console.log("Gelenk          Zusatzrauschen  fehlt");
for (const kind of ["Shoulder", "Elbow", "Hip", "Knee", "torsoLean"]) {
  const keys = ANGLE_ORDER.filter((k) => k.endsWith(kind));
  const noise = mean(
    keys.flatMap((k) =>
      r.map((t) => excessNoiseDeg(t.joints[k]!.secondDiff, m.joints[k]!.secondDiff)),
    ),
  );
  const miss = mean(keys.flatMap((k) => r.map((t) => t.joints[k]!.missing)));
  console.log(
    `${kind.padEnd(16)}${noise.toFixed(1).padStart(8)}°  ${(100 * miss).toFixed(0).padStart(7)} %`,
  );
}
