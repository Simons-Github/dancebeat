// Experiment (stage 18b): can the 2D landmarks correct the depth of MediaPipe's world landmarks?
// Result: not enough. On test+fresh the end-to-end p90 fell from 31.8 to 30.2 (−5 %, required 10 %), so
// refineDepth (best of 6 variants, inline below) is not used by the app.
// Both paths: per tracker sample (as eval-pose3d.ts) and end to end through choreoFromPoseTrack
// (as eval-import.ts), the refinement emulated between smoothing and fromLandmarks3d.
// Run: DANCEBEAT_TRACKER_DIR=… DANCEBEAT_AIST_JSON_DIR=… bun scripts/coach/eval-depth.ts [--final]
import { COCO_TO_MEDIAPIPE } from "../../src/lib/aist.ts";
import { angleDiff } from "../../src/lib/angle.ts";
import { frameAt } from "../../src/lib/pose.ts";
import { roundSkeleton } from "../../src/lib/precision.ts";
import {
  BONE_IDS,
  fromLandmarks3d,
  rotateYaw,
  type Skeleton3D,
} from "../../src/lib/skeleton/index.ts";
import { add, length, normalize, scale, sub, type Vec3 } from "../../src/lib/skeleton/vec.ts";
import type { Landmark, Landmark3d } from "../../src/lib/types.ts";
import { choreoFromPoseTrack, fillShortGaps, smoothTrack } from "../../src/lib/videoChoreo.ts";
import { rotate } from "../tracker/camera.ts";
import { CLIPS, VIDEO_FPS, loadCamera, loadJoints, videoName } from "../tracker/data.ts";
import { quantile } from "../tracker/metrics.ts";
import { bpmOf, readRun } from "../tracker/runs.ts";

interface DepthSample {
  timeMs: number;
  landmarks: Landmark[] | null;
  world?: Landmark3d[] | null | undefined;
}

/** Bones in chain order (parent first); `hip`/`mid` are virtual joints. */
type Joint = number | "hip" | "mid";
const BONES: { from: Joint; to: number | "mid"; kind: string; carry: number[] }[] = [
  { from: "hip", to: "mid", kind: "torso", carry: [] },
  { from: 12, to: 11, kind: "shoulders", carry: [] },
  { from: 11, to: 13, kind: "upperArm", carry: [] },
  { from: 13, to: 15, kind: "forearm", carry: [17, 19, 21] },
  { from: 12, to: 14, kind: "upperArm", carry: [] },
  { from: 14, to: 16, kind: "forearm", carry: [18, 20, 22] },
  { from: 23, to: 25, kind: "thigh", carry: [] },
  { from: 25, to: 27, kind: "shin", carry: [29, 31] },
  { from: 24, to: 26, kind: "thigh", carry: [] },
  { from: 26, to: 28, kind: "shin", carry: [30, 32] },
];
/** World |z| (unit bone) below which its sign is distrusted and the depth shrunk. */
const SIGN_SIGMA = 0.15;
/** Assumed focal length in image heights (perspective correction). */
const FOCAL = 1.5;
/** Half width of the window whose world z decides the depth sign. */
const SIGN_WINDOW_MS = 150;
/** Half width of the window over which the image scale is smoothed. */
const SCALE_WINDOW_MS = 500;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1] ?? 0;
};
const seen = (p: readonly number[] | undefined, dims: number) => !!p && (p[dims] ?? 1) >= 0.5;

function worldPoint(s: DepthSample, j: Joint): Vec3 | null {
  if (j === "hip" || j === "mid") {
    const a = worldPoint(s, j === "hip" ? 23 : 11);
    const b = worldPoint(s, j === "hip" ? 24 : 12);
    return a && b ? scale(add(a, b), 0.5) : null;
  }
  const p = s.world?.[j];
  return p && seen(p, 3) ? [p[0], p[1], p[2]] : null;
}

/** Image position in units of the image height. */
function imagePoint(s: DepthSample, j: Joint, aspect: number): [number, number] | null {
  if (j === "hip" || j === "mid") {
    const a = imagePoint(s, j === "hip" ? 23 : 11, aspect);
    const b = imagePoint(s, j === "hip" ? 24 : 12, aspect);
    return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null;
  }
  const p = s.landmarks?.[j];
  return p && seen(p, 2) ? [p[0] * aspect, p[1]] : null;
}

/** Image units per metre of each sample: median of projected 2D / world bone lengths. */
function imageScales(samples: readonly DepthSample[], aspect: number): (number | null)[] {
  const raw = samples.map((s) => {
    let image = 0;
    let world = 0;
    for (const b of BONES) {
      const a = worldPoint(s, b.from);
      const c = worldPoint(s, b.to);
      const p = imagePoint(s, b.from, aspect);
      const q = imagePoint(s, b.to, aspect);
      if (!a || !c || !p || !q) continue;
      image += Math.hypot(q[0] - p[0], q[1] - p[1]);
      world += Math.hypot(c[0] - a[0], c[1] - a[1]);
    }
    return world > 0.5 ? image / world : null;
  });
  let lo = 0;
  return samples.map((s, i) => {
    while (samples[lo]!.timeMs < s.timeMs - SCALE_WINDOW_MS) lo++;
    const window: number[] = [];
    for (let k = lo; k < samples.length && samples[k]!.timeMs <= s.timeMs + SCALE_WINDOW_MS; k++) {
      const v = raw[k];
      if (v != null) window.push(v);
    }
    return raw[i] == null ? null : median(window);
  });
}

/** The person's bone lengths in metres: clip median of the world lengths, left and right pooled. */
function boneLengths(samples: readonly DepthSample[]): Map<string, number> {
  const all = new Map<string, number[]>();
  for (const s of samples)
    for (const b of BONES) {
      const a = worldPoint(s, b.from);
      const c = worldPoint(s, b.to);
      if (!a || !c) continue;
      let list = all.get(b.kind);
      if (!list) all.set(b.kind, (list = []));
      list.push(length(sub(c, a)));
    }
  return new Map([...all].map(([k, v]) => [k, median(v)]));
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The refined unit direction of one bone (world axes: x right, y down, z away). */
function refineDirection(
  world: Vec3,
  image: [number, number],
  /** Projected length over full length in the image. */
  ratio: number,
  /** Extra image offset per unit depth (perspective), in units of the bone length. */
  ray: [number, number],
  /** Temporally smoothed world z (unit bone), the source of the depth sign. */
  trend: number,
): Vec3 | null {
  let depth = Math.abs(world[2]);
  const sign = Math.sign(trend);
  const r = clamp01(ratio);
  // sqrt(1 − r²) is very sensitive to the scale near r = 1: trust it only below.
  depth += clamp01((0.95 - r) / 0.35) * (Math.sqrt(1 - r * r) - depth);
  depth *= Math.tanh(Math.abs(world[2]) / SIGN_SIGMA);
  const dz = sign * depth;
  const x = image[0] + ray[0] * dz;
  const y = image[1] + ray[1] * dz;
  const n = Math.hypot(x, y);
  if (n < 1e-9) return null;
  const plane = Math.sqrt(Math.max(0, 1 - depth * depth));
  return normalize([(x / n) * plane, (y / n) * plane, dz]);
}

/** Mean unit world z of the bone from `from` to `to` within ±windowMs of sample i. */
function depthTrend(
  samples: readonly DepthSample[],
  i: number,
  from: Joint,
  to: number | "mid",
): number {
  const t = samples[i]!.timeMs;
  let sum = 0;
  for (const dir of [-1, 1])
    for (let k = dir < 0 ? i : i + 1; k >= 0 && k < samples.length; k += dir) {
      const s = samples[k]!;
      if (Math.abs(s.timeMs - t) > SIGN_WINDOW_MS) break;
      const a = worldPoint(s, from);
      const c = worldPoint(s, to);
      const d = a && c ? normalize(sub(c, a)) : null;
      if (d) sum += d[2];
    }
  return sum;
}

/**
 * Returns the samples with corrected world landmarks (same convention: metres, x right, y down,
 * z away, hip-centred). Bones whose 2D joints are not visible keep their world direction; hips,
 * head and all visibilities stay. Inputs are not changed.
 */
function refineDepth<S extends DepthSample>(samples: readonly S[], aspect: number): S[] {
  const scales = imageScales(samples, aspect);
  const lengths = boneLengths(samples);
  return samples.map((s, i) => {
    const imageScale = scales[i];
    if (!s.world || !s.landmarks || !imageScale) return s;
    const out = s.world.slice();
    const moved = new Map<Joint, Vec3>();
    const shift = (j: number, by: Vec3) => {
      const p = s.world![j];
      if (p) out[j] = [p[0] + by[0], p[1] + by[1], p[2] + by[2], p[3] ?? 1];
    };
    for (const b of BONES) {
      const a = worldPoint(s, b.from);
      const c = worldPoint(s, b.to);
      if (!a || !c) continue;
      const start = moved.get(b.from) ?? a;
      const len = length(sub(c, a));
      let dir = normalize(sub(c, a));
      const p = imagePoint(s, b.from, aspect);
      const q = imagePoint(s, b.to, aspect);
      const full = lengths.get(b.kind);
      if (dir && p && q && full) {
        const dx = q[0] - p[0];
        const dy = q[1] - p[1];
        // Perspective: a point off the optical axis also shifts in the image when its depth changes.
        const ray: [number, number] = [(p[0] - aspect / 2) / FOCAL, (p[1] - 0.5) / FOCAL];
        const ratio = Math.hypot(dx, dy) / (imageScale * full);
        const projected: [number, number] = [dx / (imageScale * full), dy / (imageScale * full)];
        const trend = depthTrend(samples, i, b.from, b.to);
        dir = refineDirection(dir, projected, ratio, ray, trend) ?? dir;
      }
      const end = dir ? add(start, scale(dir, len)) : c;
      if (b.to === "mid") {
        const by = sub(end, c);
        for (const j of [11, 12]) {
          const w = worldPoint(s, j);
          if (w) moved.set(j, add(w, by));
          shift(j, by);
        }
        moved.set("mid", end);
        // The head rides on the shoulders.
        for (let j = 0; j <= 10; j++) shift(j, by);
        continue;
      }
      let origin = start;
      if (b.kind === "shoulders") {
        // The axis turns around the (moved) shoulder centre.
        const centre = moved.get("mid") ?? scale(add(a, c), 0.5);
        origin = sub(centre, scale(dir ?? [1, 0, 0], len / 2));
        const other = add(centre, scale(dir ?? [1, 0, 0], len / 2));
        moved.set(12, origin);
        moved.set(11, other);
        shift(12, sub(origin, a));
        shift(11, sub(other, c));
        continue;
      }
      moved.set(b.to, add(origin, scale(dir ?? [0, 0, 0], len)));
      const by = sub(moved.get(b.to)!, c);
      shift(b.to, by);
      for (const j of b.carry) shift(j, by);
    }
    return { ...s, world: out };
  });
}

const DEG = 180 / Math.PI;
const STEP = 1000 / 30;
const splits = process.argv.includes("--final") ? ["test", "fresh"] : ["dev"];
type Acc = Map<string, number[]>;
const push = (m: Acc, k: string, v: number) => {
  let a = m.get(k);
  if (!a) m.set(k, (a = []));
  a.push(v);
};
const absolute = (s: Skeleton3D | undefined, id: (typeof BONE_IDS)[number]) => {
  const v = s?.bones[id];
  return v && s ? rotateYaw(v, s.root.yawDeg) : null;
};
const groupOf = (id: string) =>
  id.replace(/^(left|right)(.)/, (_, __, c: string) => c.toLowerCase());

function compare(m: Acc, split: string, own?: Skeleton3D, ref?: Skeleton3D) {
  if (!ref) return;
  if (own) push(m, "yaw", Math.abs(angleDiff(own.root.yawDeg, ref.root.yawDeg)));
  for (const id of BONE_IDS) {
    if (id === "neck") continue;
    const b = absolute(ref, id);
    if (!b) continue;
    const a = absolute(own, id);
    push(m, "missing", a ? 0 : 100);
    if (!a) continue;
    const e = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG;
    for (const k of ["all", split, groupOf(id)]) push(m, k, e);
  }
}

const clips = CLIPS.filter((c) => splits.includes(c.split)).flatMap((c) => {
  const run = readRun(`${videoName(c.clip, "c01")}.lite`);
  if (!run) return [];
  const camera = loadCamera(c.clip, "c01");
  const truth = loadJoints(c.clip).map((joints) => {
    const lm: Landmark3d[] = Array.from({ length: 33 }, () => [0, 0, 0, 0]);
    for (const [coco, mp] of COCO_TO_MEDIAPIPE) {
      const j = joints[coco];
      if (j) lm[mp] = [...rotate(camera.rotation, j).map((v) => v / 100), 1] as Landmark3d;
    }
    return fromLandmarks3d(lm);
  });
  const samples = run.track.samples.map((s) => ({
    timeMs: s.timeMs,
    landmarks: (s.poses[0] as Landmark[] | undefined) ?? null,
    world: (s.worlds?.[0] as Landmark3d[] | undefined) ?? null,
  }));
  return [{ ...c, aspect: run.track.aspect, samples, truth }];
});

for (const refined of [false, true]) {
  const perSample: Acc = new Map();
  const endToEnd: Acc = new Map();
  for (const c of clips) {
    const truthAt = (ms: number) => c.truth[Math.round((ms * VIDEO_FPS) / 1000)];
    const refine = (s: typeof c.samples) => (refined ? refineDepth(s, c.aspect) : s);

    for (const s of refine(smoothTrack(c.samples) as typeof c.samples))
      if (s.world) compare(perSample, c.split, fromLandmarks3d(s.world), truthAt(s.timeMs));

    const choreo = choreoFromPoseTrack(
      { aspect: c.aspect, samples: c.samples },
      { title: "x", bpm: bpmOf(c.clip), mirror: false },
    );
    const smoothed = refine(smoothTrack(fillShortGaps(c.samples)) as typeof c.samples);
    let previous: Skeleton3D | undefined;
    const frames = choreo.frames.map((f) => {
      if (!f.pose3d || !refined) return f;
      const t = f.timeMs + choreo.offsetMs;
      const s = smoothed.find((x) => Math.abs(x.timeMs - t) < 0.2);
      if (s?.world && !f.lowVisibility) previous = roundSkeleton(fromLandmarks3d(s.world));
      return previous ? { ...f, pose3d: previous } : f;
    });
    const end = frames.at(-1)!.timeMs;
    const own: (Skeleton3D | undefined)[] = [];
    const ref: (Skeleton3D | undefined)[] = [];
    for (let t = 0; t <= end; t += STEP) {
      own.push(frameAt(frames, t)?.pose3d);
      ref.push(truthAt(t + choreo.offsetMs));
      compare(endToEnd, c.split, own.at(-1), ref.at(-1));
    }
    for (let i = 2; i < own.length; i++)
      for (const id of BONE_IDS) {
        const [p, q, r] = [own[i - 2], own[i - 1], own[i]].map((s) => absolute(s, id));
        if (p && q && r)
          push(
            endToEnd,
            "jitter",
            Math.hypot(r[0] - 2 * q[0] + p[0], r[1] - 2 * q[1] + p[1], r[2] - 2 * q[2] + p[2]) *
              DEG,
          );
      }
  }
  console.log(`\n== ${splits.join("+")} ${refined ? "refined" : "baseline"}`);
  for (const [path, m] of [
    ["sample", perSample],
    ["e2e", endToEnd],
  ] as const)
    for (const [k, v] of m) {
      const mean = (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1);
      console.log(
        `${path.padEnd(7)}${k.padEnd(11)}` +
          (k === "missing"
            ? `${mean} %`
            : `${quantile(v, 0.5).toFixed(1)}/${quantile(v, 0.9).toFixed(1)}`),
      );
    }
}
