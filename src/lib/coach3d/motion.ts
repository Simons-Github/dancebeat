import { frameAt } from "../pose";
import {
  BONE_IDS,
  BONE_LENGTHS,
  add,
  dot,
  length,
  lerp3,
  mirror3d,
  normalize,
  rotateYaw,
  scale,
  sub,
  type BoneId,
  type Skeleton3D,
  type Vec3,
} from "../skeleton";
import type { Choreography, Frame } from "../types";

/**
 * From stored poses to a body standing on a floor (pure logic, no three.js). World system of
 * `Skeleton3D`: x toward the dancer's left at yaw 0, y up, z toward the viewer; floor at y = 0.
 */

/** Height of the ankle joint above the sole. */
export const ANKLE_HEIGHT_M = 0.085;
/** Sampling of the precomputed floor track. */
export const TRACK_STEP_MS = 1000 / 30;
/** A foot this much higher than the other one carries no weight. */
const LIFT_M = 0.06;
/** Steps are kept, slow drift is not: the track returns to the centre over about this time. */
const CENTER_MS = 8000;
/** A foot this close to the floor and this slow is planted. */
const PLANT_HEIGHT_M = 0.05;
const PLANT_SPEED_M_S = 0.55;
/** Shortest stance; blend into and out of it (steps). */
const PLANT_MIN_STEPS = 4;
const PLANT_BLEND_STEPS = 3;
/** Largest correction of a planted foot; beyond it the stance ends and a new one starts. */
const PLANT_REACH_M = 0.09;
/**
 * Smoothing of a dance from a video (standard deviation of a centred Gaussian, so no delay).
 * Pose detection trembles, and the floor track adds that up into a jerking pelvis. At 40 ms the
 * coach moves about as calmly as Meshy's clip of the same video; 60 ms cuts off fast arm hits.
 */
const SMOOTH_MS = 40;
/** Largest distance from the centre of the stage. */
const STAGE_M = 0.6;

/** `front`: the coach as a mirror image, like the 2D coach. `back`: seen from behind. */
export type CoachSide = "front" | "back";

export interface Joints {
  pelvis: Vec3;
  chest: Vec3;
  head: Vec3;
  leftShoulder: Vec3;
  rightShoulder: Vec3;
  leftElbow: Vec3;
  rightElbow: Vec3;
  leftWrist: Vec3;
  rightWrist: Vec3;
  leftHip: Vec3;
  rightHip: Vec3;
  leftKnee: Vec3;
  rightKnee: Vec3;
  leftAnkle: Vec3;
  rightAnkle: Vec3;
}

export type FullPose = { yawDeg: number; bones: Record<BoneId, Vec3> };

/** Standing relaxed; stands in for bones that were never seen. */
export const REST_BONES: Record<BoneId, Vec3> = {
  torso: [0, 1, 0],
  // Ends at the nose: about 45° forward is a level head (see rig.ts).
  neck: [0, 0.71, 0.71],
  shoulders: [1, 0, 0],
  hips: [1, 0, 0],
  leftUpperArm: [0.2, -0.98, 0],
  leftForearm: [0.1, -0.97, 0.22],
  rightUpperArm: [-0.2, -0.98, 0],
  rightForearm: [-0.1, -0.97, 0.22],
  leftThigh: [0.08, -1, 0.02],
  leftShin: [0.02, -1, -0.02],
  rightThigh: [-0.08, -1, 0.02],
  rightShin: [-0.02, -1, -0.02],
};

/** Every bone filled: from the pose, else from `last` (an unseen limb stays where it was). */
export function completePose(sk: Skeleton3D | null | undefined, last: FullPose | null): FullPose {
  const bones = {} as Record<BoneId, Vec3>;
  for (const id of BONE_IDS)
    bones[id] = normalize(sk?.bones[id] ?? last?.bones[id] ?? REST_BONES[id]) ?? [0, 1, 0];
  const seen = sk && Object.keys(sk.bones).length > 0;
  return { yawDeg: seen ? sk.root.yawDeg : (last?.yawDeg ?? 0), bones };
}

/** Joint positions with the pelvis at `pelvis`, standard bone lengths. */
export function jointsOf(pose: FullPose, pelvis: Vec3 = [0, 0, 0]): Joints {
  const along = (from: Vec3, id: BoneId, f = 1) =>
    add(from, scale(rotateYaw(pose.bones[id], pose.yawDeg), BONE_LENGTHS[id] * f));
  const chest = along(pelvis, "torso");
  const leftShoulder = along(chest, "shoulders", 0.5);
  const rightShoulder = along(chest, "shoulders", -0.5);
  const leftHip = along(pelvis, "hips", 0.5);
  const rightHip = along(pelvis, "hips", -0.5);
  const leftElbow = along(leftShoulder, "leftUpperArm");
  const rightElbow = along(rightShoulder, "rightUpperArm");
  const leftKnee = along(leftHip, "leftThigh");
  const rightKnee = along(rightHip, "rightThigh");
  return {
    pelvis,
    chest,
    head: along(chest, "neck"),
    leftShoulder,
    rightShoulder,
    leftElbow,
    rightElbow,
    leftWrist: along(leftElbow, "leftForearm"),
    rightWrist: along(rightElbow, "rightForearm"),
    leftHip,
    rightHip,
    leftKnee,
    rightKnee,
    leftAnkle: along(leftKnee, "leftShin"),
    rightAnkle: along(rightKnee, "rightShin"),
  };
}

export interface MotionSample {
  pose: FullPose;
  /** Pelvis position on the stage. */
  pelvis: Vec3;
}

/** Standing still in the middle of the stage, both feet on the floor. */
export function standingSample(): MotionSample {
  const pose = completePose(null, null);
  const { leftAnkle, rightAnkle } = jointsOf(pose);
  return { pose, pelvis: [0, ANKLE_HEIGHT_M - Math.min(leftAnkle[1], rightAnkle[1]), 0] };
}

/**
 * Bends the leg so that the ankle reaches `target` (two-bone IK), the knee staying on its side.
 * Returns thigh and shin directions in world space.
 */
export function bendLeg(hip: Vec3, knee: Vec3, target: Vec3, a: number, b: number): [Vec3, Vec3] {
  const to = sub(target, hip);
  const d = clamp(length(to), Math.abs(a - b) + 1e-3, a + b - 1e-4);
  const dir = normalize(to) ?? [0, -1, 0];
  const k = sub(knee, hip);
  const off = sub(k, scale(dir, dot(k, dir)));
  const side = length(off) > 1e-4 ? normalize(off) : null;
  const along = (a * a - b * b + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const bent = add(hip, add(scale(dir, along), scale(side ?? [0, 0, 1], out)));
  const end = add(hip, scale(dir, d));
  return [normalize(sub(bent, hip)) ?? dir, normalize(sub(end, bent)) ?? dir];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Centred moving average with half-width `r`, O(n). */
function movingMean(values: readonly number[], r: number): number[] {
  const sum = [0];
  for (const v of values) sum.push(sum.at(-1)! + v);
  return values.map((_, i) => {
    const a = Math.max(0, i - r);
    const b = Math.min(values.length, i + r + 1);
    return (sum[b]! - sum[a]!) / (b - a);
  });
}

/** Centred Gaussian over equally spaced points; the window shrinks at both ends. */
function smoothPoints(points: readonly Vec3[], sigma: number): Vec3[] {
  const r = Math.ceil(3 * sigma);
  const weights = Array.from({ length: r + 1 }, (_, k) => Math.exp(-((k / sigma) ** 2) / 2));
  return points.map((_, i) => {
    const sum: [number, number, number] = [0, 0, 0];
    let total = 0;
    for (let k = -r; k <= r; k++) {
      const p = points[i + k];
      if (!p) continue;
      const w = weights[Math.abs(k)]!;
      total += w;
      for (let c = 0; c < 3; c++) sum[c]! += w * p[c]!;
    }
    return scale(sum, 1 / total);
  });
}

/** Smooths every bone in world space, so that a trembling turn does not reach the limbs. */
function smoothPoses(poses: readonly FullPose[], sigma: number): FullPose[] {
  let yaw = poses[0]?.yawDeg ?? 0;
  const turns = poses.map((p): Vec3 => {
    yaw += ((((p.yawDeg - yaw + 180) % 360) + 360) % 360) - 180;
    return [yaw, 0, 0];
  });
  const yaws = smoothPoints(turns, sigma).map((v) => v[0]);
  const out = poses.map((p, i): FullPose => ({ yawDeg: yaws[i]!, bones: { ...p.bones } }));
  for (const id of BONE_IDS) {
    const world = poses.map((p) => rotateYaw(p.bones[id], p.yawDeg));
    smoothPoints(world, sigma).forEach((v, i) => {
      const dir = normalize(v);
      if (dir) out[i]!.bones[id] = rotateYaw(dir, -yaws[i]!);
    });
  }
  return out;
}

/**
 * Motion of a choreography on a floor. Stored poses have no reliable root position (the source
 * is centred on the hips), so it follows from the feet: the lower foot stands on the floor and
 * does not slide. Real jumps are therefore lost.
 */
export class MotionTrack {
  readonly startMs: number;
  readonly endMs: number;
  /** Floor position of the pelvis per step. */
  private readonly root: Vec3[];
  private readonly poses: FullPose[];

  constructor(
    frames: readonly Frame[],
    readonly side: CoachSide = "front",
    /** For poses detected in a video (see SMOOTH_MS). Use `MotionTrack.of` for a choreography. */
    smooth = false,
  ) {
    const list = frames as Frame[];
    this.startMs = list[0]?.timeMs ?? 0;
    this.endMs = list.at(-1)?.timeMs ?? 0;
    const n = Math.floor((this.endMs - this.startMs) / TRACK_STEP_MS) + 1;
    const sigma = SMOOTH_MS / TRACK_STEP_MS;
    let last: FullPose | null = null;
    const raw: FullPose[] = [];
    let x = 0;
    let z = 0;
    let prev: Joints | null = null;
    const xs: number[] = [];
    const zs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < n; i++) {
      const sk = frameAt(list, this.startMs + i * TRACK_STEP_MS)?.pose3d;
      // The stored pose is the real body; the front view shows its mirror image.
      const shown = sk && side === "front" ? mirror3d(sk) : sk;
      const pose = completePose(shown, last);
      if (side === "back" && shown) pose.yawDeg += 180;
      last = pose;
      raw.push(pose);
    }
    this.poses = smooth ? smoothPoses(raw, sigma) : raw;
    for (const pose of this.poses) {
      const j = jointsOf(pose);
      const l = j.leftAnkle;
      const r = j.rightAnkle;
      ys.push(ANKLE_HEIGHT_M - Math.min(l[1], r[1]));
      if (prev) {
        // Weight on the left foot: 1 when the right one is lifted, 0.5 with both down.
        const w = clamp(0.5 + (r[1] - l[1]) / (2 * LIFT_M), 0, 1);
        x -= w * (l[0] - prev.leftAnkle[0]) + (1 - w) * (r[0] - prev.rightAnkle[0]);
        z -= w * (l[2] - prev.leftAnkle[2]) + (1 - w) * (r[2] - prev.rightAnkle[2]);
      }
      prev = j;
      xs.push(x);
      zs.push(z);
    }
    const r = Math.round(CENTER_MS / TRACK_STEP_MS / 2);
    const mx = movingMean(movingMean(xs, r), r);
    const mz = movingMean(movingMean(zs, r), r);
    const root = xs.map((_, i): Vec3 => [
      clamp(xs[i]! - mx[i]!, -STAGE_M, STAGE_M),
      ys[i]!,
      clamp(zs[i]! - mz[i]!, -STAGE_M, STAGE_M),
    ]);
    this.root = smooth ? smoothPoints(root, sigma) : root;
    this.plantFeet("left");
    this.plantFeet("right");
  }

  /** Locks a foot in place while it stands and lets the leg follow. */
  private plantFeet(side: "left" | "right") {
    const joints = this.poses.map((p, i) => jointsOf(p, this.root[i]));
    const ankles = joints.map((j) => j[`${side}Ankle`]);
    const planted = ankles.map((p, i) => {
      const a = ankles[i - 1] ?? p;
      const b = ankles[i + 1] ?? p;
      const speed = (Math.hypot(b[0] - a[0], b[2] - a[2]) / 2 / TRACK_STEP_MS) * 1000;
      return p[1] - ANKLE_HEIGHT_M < PLANT_HEIGHT_M && speed < PLANT_SPEED_M_S;
    });
    const shift: [number, number][] = ankles.map(() => [0, 0]);
    for (let i = 0; i < ankles.length;) {
      if (!planted[i]) {
        i++;
        continue;
      }
      // One stance: as long as all its points stay within reach of their middle.
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      let end = i;
      for (; end < ankles.length && planted[end]; end++) {
        const p = ankles[end]!;
        const [a, b] = [Math.min(x0, p[0]), Math.max(x1, p[0])];
        const [c, d] = [Math.min(z0, p[2]), Math.max(z1, p[2])];
        if (Math.hypot(b - a, d - c) > 2 * PLANT_REACH_M) break;
        [x0, x1, z0, z1] = [a, b, c, d];
      }
      if (end - i >= PLANT_MIN_STEPS)
        for (let k = i; k < end; k++) {
          const p = ankles[k]!;
          shift[k] = [(x0 + x1) / 2 - p[0], (z0 + z1) / 2 - p[2]];
        }
      i = Math.max(end, i + 1);
    }
    const r = PLANT_BLEND_STEPS;
    for (let i = 0; i < ankles.length; i++) {
      // Inside a stance the full shift; around it the shift fades in and out.
      let [sx, sz] = shift[i]!;
      if (sx === 0 && sz === 0)
        for (let k = 1; k <= r && sx === 0 && sz === 0; k++) {
          const near = [shift[i - k], shift[i + k]].filter((s) => s && (s[0] !== 0 || s[1] !== 0));
          for (const s of near) {
            sx += (s![0] * (1 - k / (r + 1))) / near.length;
            sz += (s![1] * (1 - k / (r + 1))) / near.length;
          }
        }
      if (sx === 0 && sz === 0) continue;
      const pose = this.poses[i]!;
      const j = joints[i]!;
      const p = ankles[i]!;
      const [thigh, shin] = bendLeg(
        j[`${side}Hip`],
        j[`${side}Knee`],
        [p[0] + sx, p[1], p[2] + sz],
        BONE_LENGTHS[`${side}Thigh`],
        BONE_LENGTHS[`${side}Shin`],
      );
      pose.bones = {
        ...pose.bones,
        [`${side}Thigh`]: rotateYaw(thigh, -pose.yawDeg),
        [`${side}Shin`]: rotateYaw(shin, -pose.yawDeg),
      };
    }
  }

  /** The coach of a choreography; the dance of an imported video is smoothed. */
  static of(choreo: Pick<Choreography, "frames" | "moves">, side?: CoachSide): MotionTrack {
    return new MotionTrack(
      choreo.frames,
      side,
      choreo.moves.some((m) => m.iconId === "video"),
    );
  }

  /** Whether the choreography has 3D poses at all; if not, the 2D coach stays. */
  static supports(choreo: Pick<Choreography, "frames">): boolean {
    return choreo.frames.some((f) => f.pose3d && Object.keys(f.pose3d.bones).length >= 8);
  }

  /** Pose and pelvis at `timeMs`, held at both ends. */
  at(timeMs: number): MotionSample {
    const f = clamp((timeMs - this.startMs) / TRACK_STEP_MS, 0, Math.max(0, this.root.length - 1));
    const i = Math.floor(f);
    const a = this.poses[i];
    const ra = this.root[i];
    if (!a || !ra) return { pose: completePose(null, null), pelvis: [0, 0.85, 0] };
    const b = this.poses[i + 1];
    const rb = this.root[i + 1];
    const k = f - i;
    if (!b || !rb || k === 0) return { pose: a, pelvis: ra };
    const bones = {} as Record<BoneId, Vec3>;
    // Steps are 33 ms apart: a normalized lerp is as good as a slerp here.
    for (const id of BONE_IDS)
      bones[id] = normalize(lerp3(a.bones[id], b.bones[id], k)) ?? a.bones[id];
    const turn = ((((b.yawDeg - a.yawDeg + 180) % 360) + 360) % 360) - 180;
    return { pose: { yawDeg: a.yawDeg + turn * k, bones }, pelvis: lerp3(ra, rb, k) };
  }
}
