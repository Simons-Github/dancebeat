import type { MotionSample } from "../coach3d/motion";
import { lerp3, normalize, BONE_IDS, type BoneId, type Vec3 } from "../skeleton";

/** Pose between two others, for a soft change from one dance to another. */
export function blendSamples(a: MotionSample, b: MotionSample, k: number): MotionSample {
  const bones = {} as Record<BoneId, Vec3>;
  for (const id of BONE_IDS)
    bones[id] = normalize(lerp3(a.pose.bones[id], b.pose.bones[id], k)) ?? b.pose.bones[id];
  const turn = ((((b.pose.yawDeg - a.pose.yawDeg + 180) % 360) + 360) % 360) - 180;
  return {
    pose: { yawDeg: a.pose.yawDeg + turn * k, bones },
    pelvis: lerp3(a.pelvis, b.pelvis, k),
  };
}
