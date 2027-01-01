import { Matrix4, Quaternion, Vector3 } from "three";

import { rotateYaw, type Vec3 } from "../skeleton";
import { RIG, type RigBone } from "./body";
import { ANKLE_HEIGHT_M, jointsOf, type Joints, type MotionSample } from "./motion";

/** World position and rotation of every rig bone (rest pose = identity). */
export type RigPose = Record<RigBone, { pos: Vector3; rot: Quaternion }>;

export const createRigPose = (): RigPose =>
  Object.fromEntries(RIG.map((b) => [b, { pos: new Vector3(), rot: new Quaternion() }])) as RigPose;

const v = (p: Vec3) => new Vector3(p[0], p[1], p[2]);

/** Rotation taking x to `side` and y as close as possible to `up`. */
function basis(side: Vector3, up: Vector3): Quaternion {
  const x = side.clone().normalize();
  const z = x.clone().cross(up).normalize();
  const y = z.clone().cross(x);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

/** Turns `parent` by the shortest way so that its `rest` axis points along `dir`. */
function swing(parent: Quaternion, rest: Vector3, dir: Vector3): Quaternion {
  const from = rest.clone().applyQuaternion(parent);
  return new Quaternion().setFromUnitVectors(from, dir.clone().normalize()).multiply(parent);
}

const LEFT = new Vector3(1, 0, 0);
const RIGHT = new Vector3(-1, 0, 0);
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/**
 * Turns a motion sample into bone transforms. The source has no twist, hands, feet or head
 * turn: limbs take the shortest swing from their parent, hands follow the forearm, the head
 * mostly follows the chest and the feet point where the knees point, flat on the floor.
 */
export function poseRig(out: RigPose, { pose, pelvis }: MotionSample): Joints {
  const j = jointsOf(pose, pelvis);
  const world = (id: keyof typeof pose.bones) => v(rotateYaw(pose.bones[id], pose.yawDeg));
  const torso = world("torso");
  const chest = basis(world("shoulders"), torso);
  const hip = basis(world("hips"), torso.clone().multiplyScalar(0.5).add(UP));
  const set = (b: RigBone, pos: Vec3 | Vector3, rot: Quaternion) => {
    out[b].pos.copy(pos instanceof Vector3 ? pos : v(pos));
    out[b].rot.copy(rot);
  };
  set("pelvis", j.pelvis, hip);
  set("spine", v(j.pelvis).lerp(v(j.chest), 0.45), hip.clone().slerp(chest, 0.5));
  set("chest", j.chest, chest);

  // The neck bone ends at the nose: about 45° forward is a level head (median of the demos).
  const neckRest = new Vector3(0, 0.71, 0.71).applyQuaternion(chest);
  const nod = new Quaternion().setFromUnitVectors(neckRest.normalize(), world("neck"));
  const head = new Quaternion().slerp(nod, 0.5).multiply(chest);
  set("head", v(j.chest).addScaledVector(UP.clone().applyQuaternion(chest), 0.07), head);

  for (const s of ["left", "right"] as const) {
    const rest = s === "left" ? LEFT : RIGHT;
    const upper = swing(chest, rest, world(`${s}UpperArm`));
    const fore = swing(upper, rest, world(`${s}Forearm`));
    // A raised arm takes the shoulder up with it (the source joints stay where they are).
    const raise = Math.max(0, world(`${s}UpperArm`).y);
    const up = UP.clone()
      .applyQuaternion(chest)
      .multiplyScalar(raise * 0.035);
    set(`${s}UpperArm`, v(j[`${s}Shoulder`]).add(up), upper);
    set(`${s}Forearm`, j[`${s}Elbow`], fore);
    // Relaxed wrist: the hand hangs a little towards the palm.
    const droop = new Quaternion().setFromAxisAngle(FORWARD, s === "left" ? -0.12 : 0.12);
    set(`${s}Hand`, j[`${s}Wrist`], fore.clone().multiply(droop));

    const thigh = swing(hip, DOWN, world(`${s}Thigh`));
    const shin = swing(thigh, DOWN, world(`${s}Shin`));
    set(`${s}Thigh`, j[`${s}Hip`], thigh);
    set(`${s}Shin`, j[`${s}Knee`], shin);

    const ankle = v(j[`${s}Ankle`]);
    const forward = new Vector3(0, 0, 1).applyQuaternion(hip);
    const knee = new Vector3(0, 0, 1).applyQuaternion(thigh);
    forward.add(knee.setY(0)).setY(0);
    if (forward.lengthSq() < 1e-4) forward.set(0, 0, 1).applyQuaternion(hip).setY(0);
    forward.normalize();
    // Slightly turned out; toes drop as the foot leaves the floor.
    forward.applyAxisAngle(UP, s === "left" ? 0.17 : -0.17);
    const lift = Math.min(1, Math.max(0, (ankle.y - ANKLE_HEIGHT_M - 0.02) / 0.25));
    const flat = basis(UP.clone().cross(forward), UP);
    const drop = new Quaternion().setFromAxisAngle(LEFT, lift * 0.7);
    set(`${s}Foot`, ankle, flat.multiply(drop));
  }
  return j;
}
