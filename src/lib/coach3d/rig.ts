import { Matrix4, Quaternion, Vector3 } from "three";

import { rotateYaw, type Vec3 } from "../skeleton";
import { REST, RIG, type RigBone } from "./body";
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

const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
/** Relaxed bend of the three joints of each finger (radians): the little finger curls most. */
const CURL: Record<(typeof FINGERS)[number], [number, number, number]> = {
  Thumb: [0.08, 0.14, 0.18],
  Index: [0.16, 0.24, 0.18],
  Middle: [0.24, 0.34, 0.24],
  Ring: [0.3, 0.42, 0.3],
  Pinky: [0.36, 0.48, 0.34],
};
/** Turn of the palm toward the viewer as the arm goes up (radians). */
const PALM_TURN = -1.2;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Puts a bone that has no joint of its own in the source where its parent carries it. */
function carry(
  out: RigPose,
  rest: Record<RigBone, Vec3>,
  bone: RigBone,
  parent: RigBone,
  rot?: Quaternion,
) {
  const p = out[parent];
  out[bone].pos.copy(v(rest[bone]).sub(v(rest[parent])).applyQuaternion(p.rot).add(p.pos));
  out[bone].rot.copy(rot ?? p.rot);
}

/**
 * Turns a motion sample into bone transforms. The source has no twist, hands, feet or head
 * turn: limbs take the shortest swing from their parent, hands follow the forearm, the head
 * mostly follows the chest and the feet point where the knees point, flat on the floor.
 * Everything finer (palm turn spread over the twist bones, fingers, shoulders, neck, toes) is
 * derived from the limb directions, not measured. `rest` is the rest pose of the figure.
 */
export function poseRig(
  out: RigPose,
  { pose, pelvis }: MotionSample,
  rest: Record<RigBone, Vec3> = REST,
  // Off for the figure generated in code: it has no twist bones, its wrists would pinch.
  palmTurn = true,
): Joints {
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
  carry(out, rest, "neck", "chest", chest.clone().slerp(head, 0.5));

  for (const s of ["left", "right"] as const) {
    const axis = s === "left" ? LEFT : RIGHT;
    const upper = swing(chest, axis, world(`${s}UpperArm`));
    const fore = swing(upper, axis, world(`${s}Forearm`));
    // A raised arm takes the shoulder up with it (the source joints stay where they are).
    const raise = Math.max(0, world(`${s}UpperArm`).y);
    const up = UP.clone()
      .applyQuaternion(chest)
      .multiplyScalar(raise * 0.035);
    set(`${s}UpperArm`, v(j[`${s}Shoulder`]).add(up), upper);
    set(`${s}Forearm`, j[`${s}Elbow`], fore);
    // The shoulder goes part of the way with the arm.
    const lifted = axis.clone().applyQuaternion(chest);
    const toArm = new Quaternion().setFromUnitVectors(lifted, world(`${s}UpperArm`).normalize());
    const shoulder = new Quaternion().slerp(toArm, 0.1 + 0.18 * raise).multiply(chest);
    carry(out, rest, `${s}Shoulder`, "chest", shoulder);
    // The higher the hand, the more the palm turns to the front; the arm turns with it.
    const high = Math.max(world(`${s}UpperArm`).y, world(`${s}Forearm`).y);
    const palm = palmTurn ? PALM_TURN * smooth(0.1, 0.85, high) : 0;
    const twist = (q: Quaternion, share: number) =>
      q.clone().multiply(new Quaternion().setFromAxisAngle(axis, palm * share * axis.x));
    // Relaxed wrist: the hand hangs a little towards the palm.
    const droop = new Quaternion().setFromAxisAngle(FORWARD, s === "left" ? -0.12 : 0.12);
    set(`${s}Hand`, j[`${s}Wrist`], twist(fore, 1).multiply(droop));
    carry(out, rest, `${s}UpperArmTwist`, `${s}UpperArm`, twist(upper, 0.2));
    carry(out, rest, `${s}ForearmTwist`, `${s}Forearm`, twist(fore, 0.55));
    // Fingers hang loosely and open as the arm stretches up.
    const open = 1 - 0.6 * smooth(0.2, 0.9, high);
    for (const finger of FINGERS) {
      let parent: RigBone = `${s}Hand`;
      let bend = out[parent].rot.clone();
      const joints = [`${s}${finger}1`, `${s}${finger}2`, `${s}${finger}3`] as const;
      for (const [n, bone] of joints.entries()) {
        // The last joint has no end point: it points on like the one before.
        const [from, to] = n < 2 ? [bone, joints[n + 1]!] : [joints[1], bone];
        const along = v(rest[to]).sub(v(rest[from]));
        // Turning about this axis moves the finger toward the palm.
        const hinge = along.normalize().cross(DOWN);
        if (hinge.lengthSq() > 1e-6)
          bend = bend
            .clone()
            .multiply(
              new Quaternion().setFromAxisAngle(hinge.normalize(), CURL[finger][n]! * open),
            );
        carry(out, rest, bone, parent, bend);
        parent = bone;
      }
    }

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
    // The toe stays a little behind when the foot leaves the floor.
    const toe = out[`${s}Foot`].rot
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(LEFT, -lift * 0.3));
    carry(out, rest, `${s}Toe`, `${s}Foot`, toe);
    // Hair follows the head; the figure lets it swing.
    carry(out, rest, `${s}Bun`, "head");
    carry(out, rest, `${s}Strand`, "head");
  }
  return j;
}
