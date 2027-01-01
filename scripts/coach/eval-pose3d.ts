// How good is the 3D pose from one camera? Compares MediaPipe's world landmarks (tracker bench
// runs) with the AIST++ mocap of the same performance, as the bone directions a 3D coach shows.
// Run: DANCEBEAT_TRACKER_DIR=… DANCEBEAT_AIST_JSON_DIR=… bun scripts/coach/eval-pose3d.ts [--model=full]
import { COCO_TO_MEDIAPIPE } from "../../src/lib/aist.ts";
import { angleDiff } from "../../src/lib/angle.ts";
import { BONE_IDS, fromLandmarks3d, rotateYaw, type BoneId } from "../../src/lib/skeleton/index.ts";
import type { Landmark, Landmark3d } from "../../src/lib/types.ts";
import { smoothTrack } from "../../src/lib/videoChoreo.ts";
import { rotate } from "../tracker/camera.ts";
import { CLIPS, VIDEO_FPS, loadCamera, loadJoints, videoName } from "../tracker/data.ts";
import { quantile } from "../tracker/metrics.ts";
import { readRun } from "../tracker/runs.ts";

const model = process.argv.includes("--model=full") ? "full" : "lite";
const DEG = 180 / Math.PI;
const errors = new Map<string, number[]>();
const rec = (k: string, v: number) => {
  let a = errors.get(k);
  if (!a) errors.set(k, (a = []));
  a.push(v);
};
let missing = 0;
let total = 0;
for (const { clip, split } of CLIPS) {
  const run = readRun(`${videoName(clip, "c01")}.${model}`);
  if (!run) continue;
  const camera = loadCamera(clip, "c01");
  const joints = loadJoints(clip);
  const track = smoothTrack(
    run.track.samples.map((s) => ({
      timeMs: s.timeMs,
      landmarks: (s.poses[0] as Landmark[] | undefined) ?? null,
      world: (s.worlds?.[0] as Landmark3d[] | undefined) ?? null,
    })),
  );
  for (const s of track) {
    const truth = joints[Math.round((s.timeMs * VIDEO_FPS) / 1000)];
    if (!truth || !s.world) continue;
    const lm: Landmark3d[] = Array.from({ length: 33 }, () => [0, 0, 0, 0]);
    for (const [coco, mp] of COCO_TO_MEDIAPIPE) {
      const j = truth[coco];
      if (j) lm[mp] = [...rotate(camera.rotation, j).map((v) => v / 100), 1] as Landmark3d;
    }
    const a = fromLandmarks3d(lm);
    const b = fromLandmarks3d(s.world);
    rec(`yaw`, Math.abs(angleDiff(a.root.yawDeg, b.root.yawDeg)));
    for (const id of BONE_IDS as readonly BoneId[]) {
      const u = a.bones[id];
      if (!u) continue;
      total++;
      const v = b.bones[id];
      if (!v) {
        missing++;
        continue;
      }
      const x = rotateYaw(u, a.root.yawDeg);
      const y = rotateYaw(v, b.root.yawDeg);
      const dot = Math.max(-1, Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]));
      const e = Math.acos(dot) * DEG;
      rec(id, e);
      if (id !== "neck") {
        rec(`all`, e);
        rec(`split ${split}`, e);
      }
    }
  }
}
console.log(`model ${model}, missing bones ${((100 * missing) / total).toFixed(1)} %`);
for (const [k, v] of errors)
  console.log(
    k.padEnd(16),
    [0.5, 0.75, 0.9, 0.97].map((q) => quantile(v, q).toFixed(1).padStart(6)).join(""),
    `  n=${v.length}`,
  );
