import { BONE_LENGTHS, type Vec3 } from "../skeleton";
import { blend, cut, ellipsoid, limb, surfaceNets, type Sdf, type SurfaceMesh } from "./surface";

/**
 * The coach's body, generated in code (no third-party model): a figure in a T-pose built from
 * soft shapes, one mesh per garment, each vertex bound to the rig.
 */

export const RIG = [
  "pelvis",
  "spine",
  "chest",
  "head",
  "leftUpperArm",
  "leftForearm",
  "leftHand",
  "rightUpperArm",
  "rightForearm",
  "rightHand",
  "leftThigh",
  "leftShin",
  "leftFoot",
  "rightThigh",
  "rightShin",
  "rightFoot",
] as const;
export type RigBone = (typeof RIG)[number];

const L = BONE_LENGTHS;
const sx = L.shoulders / 2;
const hx = L.hips / 2;
const chestY = L.torso;
const arm = L.leftUpperArm;
const fore = L.leftForearm;
const thigh = L.leftThigh;
const shin = L.leftShin;
const ankleY = -thigh - shin;
/** Centre of the head above the shoulder line. */
export const HEAD_Y = 0.255;

/** Joint a rig bone turns about, in the rest pose (pelvis at the origin, arms sideways). */
export const REST: Record<RigBone, Vec3> = {
  pelvis: [0, 0, 0],
  spine: [0, chestY * 0.45, 0],
  chest: [0, chestY, 0],
  head: [0, chestY + 0.07, 0],
  leftUpperArm: [sx, chestY, 0],
  leftForearm: [sx + arm, chestY, 0],
  leftHand: [sx + arm + fore, chestY, 0],
  rightUpperArm: [-sx, chestY, 0],
  rightForearm: [-sx - arm, chestY, 0],
  rightHand: [-sx - arm - fore, chestY, 0],
  leftThigh: [hx, 0, 0],
  leftShin: [hx, -thigh, 0],
  leftFoot: [hx, ankleY, 0],
  rightThigh: [-hx, 0, 0],
  rightShin: [-hx, -thigh, 0],
  rightFoot: [-hx, ankleY, 0],
};

/** Line each bone influences, for the binding. */
const INFLUENCE: Record<RigBone, [Vec3, Vec3]> = {
  pelvis: [
    [-hx * 0.6, 0, 0],
    [hx * 0.6, 0.02, 0],
  ],
  spine: [
    [0, chestY * 0.35, 0],
    [0, chestY * 0.55, 0],
  ],
  chest: [
    [-sx * 0.55, chestY - 0.06, 0],
    [sx * 0.55, chestY - 0.06, 0],
  ],
  head: [
    [0, chestY + 0.15, 0],
    [0, chestY + 0.38, 0],
  ],
  leftUpperArm: [REST.leftUpperArm, REST.leftForearm],
  leftForearm: [REST.leftForearm, REST.leftHand],
  leftHand: [REST.leftHand, [REST.leftHand[0] + 0.14, chestY, 0]],
  rightUpperArm: [REST.rightUpperArm, REST.rightForearm],
  rightForearm: [REST.rightForearm, REST.rightHand],
  rightHand: [REST.rightHand, [REST.rightHand[0] - 0.14, chestY, 0]],
  leftThigh: [[hx, -0.06, 0], REST.leftShin],
  leftShin: [REST.leftShin, REST.leftFoot],
  leftFoot: [
    [hx, ankleY - 0.03, 0],
    [hx, ankleY - 0.05, 0.14],
  ],
  rightThigh: [[-hx, -0.06, 0], REST.rightShin],
  rightShin: [REST.rightShin, REST.rightFoot],
  rightFoot: [
    [-hx, ankleY - 0.03, 0],
    [-hx, ankleY - 0.05, 0.14],
  ],
};

export type PartName = "skin" | "hair" | "top" | "trim" | "pants" | "shoes" | "soles";

export interface BodyPart extends SurfaceMesh {
  name: PartName;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

/** The same shape on both sides of the body. */
const both = (k: number, make: (s: 1 | -1) => Sdf): Sdf => blend(k, make(1), make(-1));

const headC: Vec3 = [0, chestY + HEAD_Y, 0.012];

function shapes(): { name: PartName; sdf: Sdf; min: Vec3; max: Vec3; bones?: RigBone[] }[] {
  const y = chestY;
  const reach = sx + arm + fore;
  const hand = (s: 1 | -1) =>
    blend(
      0.02,
      ellipsoid([s * (reach + 0.055), y, 0.0], [0.055, 0.026, 0.043]),
      limb([s * (reach - 0.03), y, 0], [s * (reach + 0.03), y, 0], 0.027, 0.03),
      limb([s * (reach + 0.08), y, 0], [s * (reach + 0.145), y - 0.004, 0], 0.026, 0.02),
      limb([s * (reach + 0.03), y, 0.035], [s * (reach + 0.085), y - 0.004, 0.066], 0.015, 0.013),
    );
  const skin = blend(
    0.03,
    ellipsoid(headC, [0.096, 0.122, 0.108]),
    ellipsoid([0, headC[1] - 0.06, 0.028], [0.07, 0.066, 0.078]),
    limb([0, y - 0.02, -0.005], [0, y + 0.16, 0.0], 0.05, 0.047),
    both(0.001, (s) => ellipsoid([s * 0.098, headC[1] - 0.012, 0], [0.016, 0.03, 0.02])),
    both(0.001, hand),
    both(0.001, (s) => limb([s * hx, ankleY + 0.13, 0], [s * hx, ankleY, 0], 0.036, 0.034)),
  );
  const hairCap = cut(
    ellipsoid([0, headC[1] + 0.022, -0.012], [0.112, 0.128, 0.122]),
    // Forehead and face stay free.
    ellipsoid([0, headC[1] - 0.105, 0.125], [0.098, 0.128, 0.105]),
  );
  const hair = blend(
    0.025,
    hairCap,
    both(0.02, (s) => ellipsoid([s * 0.078, headC[1] + 0.128, -0.03], [0.05, 0.052, 0.05])),
  );
  const sleeve = (s: 1 | -1) =>
    blend(
      0.004,
      limb([s * sx * 0.75, y - 0.012, 0], [s * (sx + arm), y - 0.01, 0], 0.083, 0.066),
      limb([s * (sx + arm), y - 0.01, 0], [s * (reach - 0.055), y - 0.004, 0], 0.066, 0.056),
    );
  const torso = blend(
    0.09,
    limb([0, 0.1, 0], [0, y - 0.11, 0], 0.166, 0.156, 0.8),
    limb([-sx * 0.62, y - 0.055, 0], [sx * 0.62, y - 0.055, 0], 0.088, 0.088, 0.95),
  );
  const hood = blend(
    0.03,
    limb([-0.055, y + 0.045, -0.07], [0.055, y + 0.045, -0.07], 0.058, 0.058),
    both(0.02, (s) =>
      limb([s * 0.075, y + 0.04, -0.05], [s * 0.03, y - 0.005, 0.085], 0.036, 0.022),
    ),
  );
  const hem: Sdf = (x, yy, z) =>
    hypotBox(Math.hypot(x, z / 0.74) - 0.19, Math.abs(yy - 0.045) - 0.045) * 0.74 - 0.012;
  const top = blend(0.045, blend(0.05, torso, hem), both(0.05, sleeve), hood);
  const ring = (c: Vec3, axis: "x" | "y", r: number, h: number, flat = 1): Sdf =>
    axis === "x"
      ? limb([c[0] - h, c[1], c[2]], [c[0] + h, c[1], c[2]], r, r, flat)
      : limb([c[0], c[1] - h, c[2]], [c[0], c[1] + h, c[2]], r, r, flat);
  const trim = blend(
    0.004,
    both(0.001, (s) =>
      cut(
        ring([s * (reach - 0.035), y - 0.003, 0], "x", 0.046, 0.02),
        limb([s * reach - 0.2, y, 0], [s * reach + 0.2, y, 0], 0.03, 0.03),
      ),
    ),
    // Ribbed hem of the hoodie.
    (x, yy, z) =>
      hypotBox(Math.hypot(x, z / 0.74) - 0.186, Math.abs(yy + 0.022) - 0.02) * 0.74 - 0.01,
    both(0.001, (s) =>
      limb([s * 0.032, y - 0.03, 0.122], [s * 0.037, y - 0.16, 0.139], 0.0062, 0.0062),
    ),
  );
  const pants = blend(
    0.05,
    ellipsoid([0, 0.0, -0.004], [0.145, 0.088, 0.105]),
    both(0.02, (s) =>
      blend(
        0.006,
        limb([s * hx * 0.72, -0.05, 0], [s * hx, -thigh, 0], 0.097, 0.08),
        limb([s * hx, -thigh, 0], [s * hx, ankleY + 0.1, 0], 0.08, 0.072),
        limb([s * hx, ankleY + 0.1, 0], [s * hx, ankleY + 0.07, 0], 0.072, 0.062),
      ),
    ),
  );
  const shoe = (s: 1 | -1) =>
    blend(
      0.035,
      limb([s * hx, ankleY + 0.012, -0.006], [s * hx, ankleY - 0.03, -0.012], 0.05, 0.05),
      limb([s * hx, ankleY - 0.034, 0.02], [s * (hx + 0.008), ankleY - 0.042, 0.13], 0.048, 0.045),
    );
  const soleBox = (s: 1 | -1): Sdf => {
    const line = limb([s * hx, 0, -0.022], [s * (hx + 0.008), 0, 0.138], 0.05, 0.053);
    return (x, yy, z) =>
      hypotBox(line(x, 0, z) + 0.008, Math.abs(yy - (ankleY - 0.071)) - 0.006) - 0.008;
  };
  const floor = ankleY - 0.066;
  const shoes: Sdf = (x, yy, z) =>
    Math.max(Math.min(shoe(1)(x, yy, z), shoe(-1)(x, yy, z)), floor - yy);
  const headBones: RigBone[] = ["head"];
  const feet: RigBone[] = ["leftFoot", "rightFoot"];
  return [
    {
      name: "skin",
      sdf: skin,
      min: [-reach - 0.2, ankleY - 0.06, -0.13],
      max: [reach + 0.2, y + 0.42, 0.15],
    },
    {
      name: "hair",
      sdf: hair,
      min: [-0.15, y + 0.1, -0.16],
      max: [0.15, y + 0.48, 0.14],
      bones: headBones,
    },
    { name: "top", sdf: top, min: [-reach, -0.13, -0.19], max: [reach, y + 0.14, 0.18] },
    {
      name: "trim",
      sdf: trim,
      min: [-reach - 0.02, -0.05, -0.17],
      max: [reach + 0.02, y + 0.07, 0.17],
    },
    { name: "pants", sdf: pants, min: [-0.26, ankleY, -0.15], max: [0.26, 0.12, 0.15] },
    {
      name: "shoes",
      sdf: shoes,
      min: [-0.22, ankleY - 0.1, -0.1],
      max: [0.22, ankleY + 0.08, 0.21],
      bones: feet,
    },
    {
      name: "soles",
      sdf: (x, a, z) => Math.min(soleBox(1)(x, a, z), soleBox(-1)(x, a, z)),
      min: [-0.22, ankleY - 0.1, -0.1],
      max: [0.22, ankleY - 0.04, 0.21],
      bones: feet,
    },
  ];
}

/** Distance to a rounded box corner from the two distances to its faces. */
const hypotBox = (a: number, b: number) =>
  Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0));

/** Up to four bones per vertex, weighted by how close their line is. */
function bind(mesh: SurfaceMesh, only?: RigBone[]) {
  const count = mesh.positions.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const bones = only ?? RIG;
  const lines = bones.map((b) => limb(...INFLUENCE[b], 0, 0));
  const ids = bones.map((b) => RIG.indexOf(b));
  const sides = bones.map((b) => (b.startsWith("left") ? 1 : b.startsWith("right") ? -1 : 0));
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [
      mesh.positions[3 * i]!,
      mesh.positions[3 * i + 1]!,
      mesh.positions[3 * i + 2]!,
    ];
    const near: { bone: number; d: number }[] = [];
    for (let b = 0; b < lines.length; b++) {
      // A limb never pulls on the other side of the body.
      if ((sides[b] === 1 && x < -0.01) || (sides[b] === -1 && x > 0.01)) continue;
      near.push({ bone: ids[b]!, d: lines[b]!(x, y, z) });
    }
    near.sort((p, q) => p.d - q.d);
    near.length = Math.min(4, near.length);
    let sum = 0;
    for (const n of near) sum += n.d = 1 / (n.d + 0.012) ** 5;
    near.forEach(({ bone, d }, k) => {
      skinIndex[4 * i + k] = bone;
      skinWeight[4 * i + k] = d / sum;
    });
  }
  return { skinIndex, skinWeight };
}

/** `cell`: size of the surface grid in metres; smaller is smoother and slower. */
export function buildBody(cell = 0.016): BodyPart[] {
  return shapes().map(({ name, sdf, min, max, bones }) => {
    const fine =
      name === "pants" || name === "top" ? cell : name === "skin" ? cell * 0.7 : cell * 0.55;
    const mesh = surfaceNets(sdf, min, max, fine);
    return { name, ...mesh, ...bind(mesh, bones) };
  });
}
