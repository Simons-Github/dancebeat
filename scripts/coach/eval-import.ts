// End to end: tracker run -> choreoFromPoseTrack -> frameAt().pose3d, against the mocap, and how
// much the coach jitters (mean angular acceleration of the bones, mocap = reference).
// Run: DANCEBEAT_TRACKER_DIR=… DANCEBEAT_AIST_JSON_DIR=… bun scripts/coach/eval-import.ts
import { angleDiff } from "../../src/lib/angle.ts";
import { COCO_TO_MEDIAPIPE } from "../../src/lib/aist.ts";
import { frameAt } from "../../src/lib/pose.ts";
import {
  BONE_IDS,
  fromLandmarks3d,
  rotateYaw,
  type Skeleton3D,
  type Vec3,
} from "../../src/lib/skeleton/index.ts";
import type { Landmark3d } from "../../src/lib/types.ts";
import { choreoFromPoseTrack } from "../../src/lib/videoChoreo.ts";
import { rotate } from "../tracker/camera.ts";
import { CLIPS, VIDEO_FPS, loadCamera, loadJoints, videoName } from "../tracker/data.ts";
import { quantile } from "../tracker/metrics.ts";
import { bpmOf, readRun } from "../tracker/runs.ts";

const DEG = 180 / Math.PI;
const between = (x: Vec3, y: Vec3) =>
  Math.acos(Math.max(-1, Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]))) * DEG;
const absolute = (s: Skeleton3D | undefined, id: (typeof BONE_IDS)[number]) => {
  const v = s?.bones[id];
  return v && s ? rotateYaw(v, s.root.yawDeg) : null;
};
const STEP = 1000 / 30;
for (const split of ["dev", "test", "fresh"]) {
  const err: number[] = [];
  const yaw: number[] = [];
  const jitter: number[] = [];
  const jitterTruth: number[] = [];
  let missing = 0;
  let total = 0;
  for (const c of CLIPS.filter((x) => x.split === split)) {
    const run = readRun(`${videoName(c.clip, "c01")}.lite`);
    if (!run) continue;
    const camera = loadCamera(c.clip, "c01");
    const truth = loadJoints(c.clip).map((joints) => {
      const lm: Landmark3d[] = Array.from({ length: 33 }, () => [0, 0, 0, 0]);
      for (const [coco, mp] of COCO_TO_MEDIAPIPE) {
        const j = joints[coco];
        if (j) lm[mp] = [...rotate(camera.rotation, j).map((v) => v / 100), 1] as Landmark3d;
      }
      return fromLandmarks3d(lm);
    });
    const choreo = choreoFromPoseTrack(
      {
        aspect: run.track.aspect,
        samples: run.track.samples.map((s) => ({
          timeMs: s.timeMs,
          landmarks: s.poses[0] ?? null,
          world: s.worlds?.[0] ?? null,
        })),
      },
      { title: "x", bpm: bpmOf(c.clip), mirror: false },
    );
    const end = choreo.frames.at(-1)!.timeMs;
    const own: (Skeleton3D | undefined)[] = [];
    const ref: (Skeleton3D | undefined)[] = [];
    for (let t = 0; t <= end; t += STEP) {
      own.push(frameAt(choreo.frames, t)?.pose3d);
      ref.push(truth[Math.round(((t + choreo.offsetMs) * VIDEO_FPS) / 1000)]);
    }
    own.forEach((s, i) => {
      const r = ref[i];
      if (s && r) yaw.push(Math.abs(angleDiff(s.root.yawDeg, r.root.yawDeg)));
      for (const id of BONE_IDS) {
        if (id === "neck") continue;
        const b = absolute(r, id);
        if (!b) continue;
        total++;
        const a = absolute(s, id);
        if (!a) missing++;
        else err.push(between(a, b));
      }
    });
    for (const [series, out] of [
      [own, jitter],
      [ref, jitterTruth],
    ] as const)
      for (let i = 2; i < series.length; i++)
        for (const id of BONE_IDS) {
          const [p, q, r] = [series[i - 2], series[i - 1], series[i]].map((s) => absolute(s, id));
          if (p && q && r)
            out.push(
              Math.hypot(r[0] - 2 * q[0] + p[0], r[1] - 2 * q[1] + p[1], r[2] - 2 * q[2] + p[2]) *
                DEG,
            );
        }
  }
  const q = (v: number[], x: number) => quantile(v, x).toFixed(1);
  console.log(
    `${split.padEnd(6)} bones ${q(err, 0.5)}/${q(err, 0.9)}°  yaw ${q(yaw, 0.5)}/${q(yaw, 0.9)}°  ` +
      `missing ${((100 * missing) / total).toFixed(1)} %  jitter ${q(jitter, 0.5)}/${q(jitter, 0.9)} (mocap ${q(jitterTruth, 0.5)}/${q(jitterTruth, 0.9)})`,
  );
}
