import { BONE_LENGTHS, type Vec3 } from "../skeleton";
import {
  blend,
  cut,
  ellipsoid,
  limb,
  smoothMin,
  surfaceNets,
  type Sdf,
  type SurfaceMesh,
} from "./surface";

/**
 * The coach's body, generated in code (no third-party model): a figure in a T-pose built from
 * soft shapes, one mesh per garment, each vertex bound to the rig.
 */

/** The bones the generated body is bound to; the Blender model has more (see `EXTRA_BONES`). */
const BODY_BONES = [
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
type BodyBone = (typeof BODY_BONES)[number];

const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
type Side = "left" | "right";
type Finger = `${Side}${(typeof FINGERS)[number]}${1 | 2 | 3}`;
type Extra = "Shoulder" | "UpperArmTwist" | "ForearmTwist" | "Toe" | "Bun" | "Strand";
type ExtraBone = "neck" | Finger | `${Side}${Extra}`;

const EXTRA_BONES: ExtraBone[] = [
  "neck",
  ...(["left", "right"] as const).flatMap((s): ExtraBone[] => [
    `${s}Shoulder`,
    `${s}UpperArmTwist`,
    `${s}ForearmTwist`,
    ...FINGERS.flatMap((f) => ([1, 2, 3] as const).map((n): Finger => `${s}${f}${n}`)),
    `${s}Toe`,
    `${s}Bun`,
    `${s}Strand`,
  ]),
];

export type RigBone = BodyBone | ExtraBone;
export const RIG: readonly RigBone[] = [...BODY_BONES, ...EXTRA_BONES];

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
export const HEAD_Y = 0.262;
/** The head is drawn larger than life, as in most dance games: the face stays readable. */
export const HEAD_SCALE = 1.42;

const BODY_REST: Record<BodyBone, Vec3> = {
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

/**
 * Joint a rig bone turns about, in the rest pose (pelvis at the origin, arms sideways). The
 * extra bones carry nothing in the generated body; the model brings their real places.
 */
export const REST: Record<RigBone, Vec3> = {
  ...(Object.fromEntries(EXTRA_BONES.map((b) => [b, [0, 0, 0]])) as unknown as Record<
    ExtraBone,
    Vec3
  >),
  ...BODY_REST,
};

/** Line each bone influences, for the binding. */
const INFLUENCE: Record<BodyBone, [Vec3, Vec3]> = {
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

function shapes(): { name: PartName; sdf: Sdf; min: Vec3; max: Vec3; bones?: BodyBone[] }[] {
  const y = chestY;
  const reach = sx + arm + fore;
  const finger = (s: 1 | -1, z: number, len: number, r: number) =>
    blend(
      0.01,
      limb(
        [s * (reach + 0.07), y, z],
        [s * (reach + 0.07 + len * 0.55), y - 0.008, z * 1.15],
        r,
        r,
      ),
      limb(
        [s * (reach + 0.07 + len * 0.55), y - 0.008, z * 1.15],
        [s * (reach + 0.07 + len), y - 0.034, z * 1.1],
        r,
        r * 0.9,
      ),
    );
  // Cartoon hand: palm down, three loosely curled fingers and a thumb.
  const hand = (s: 1 | -1) =>
    blend(
      0.014,
      ellipsoid([s * (reach + 0.05), y, 0], [0.056, 0.03, 0.05]),
      limb([s * (reach - 0.04), y, 0], [s * (reach + 0.03), y, 0], 0.031, 0.033),
      finger(s, 0.032, 0.075, 0.0185),
      finger(s, 0, 0.088, 0.0195),
      finger(s, -0.032, 0.07, 0.018),
      limb([s * (reach + 0.025), y, 0.035], [s * (reach + 0.07), y - 0.012, 0.075], 0.019, 0.017),
    );
  /** A point given relative to the middle of the unscaled head. */
  const H = HEAD_SCALE;
  const at = (px: number, py: number, pz: number): Vec3 => [
    px * H,
    headC[1] + py * H,
    headC[2] + pz * H,
  ];
  const size = (rx: number, ry: number, rz: number): Vec3 => [rx * H, ry * H, rz * H];
  const skin = blend(
    0.03,
    ellipsoid(at(0, 0.005, 0), size(0.1, 0.112, 0.104)),
    ellipsoid(at(0, -0.052, 0.022), size(0.078, 0.062, 0.078)),
    limb([0, y - 0.02, -0.005], [0, y + 0.14, 0], 0.052, 0.05),
    both(0.001, hand),
    both(0.001, (s) => limb([s * hx, ankleY + 0.13, 0], [s * hx, ankleY, 0], 0.036, 0.034)),
  );
  const nose = ellipsoid(at(0, -0.02, 0.105), size(0.0125, 0.013, 0.014));
  const face = (px: number, py: number, pz: number) =>
    smoothMin(skin(px, py, pz), nose(px, py, pz), 0.012);
  const hairCap = cut(
    ellipsoid(at(0, 0.02, -0.014), size(0.114, 0.118, 0.12)),
    // The face stays free.
    ellipsoid(at(0, -0.062, 0.12), size(0.104, 0.118, 0.1)),
  );
  const lock = (from: Vec3, to: Vec3, ra: number, rb: number) => limb(from, to, ra * H, rb * H);
  const hair = blend(
    0.022,
    hairCap,
    // Swept fringe from a side parting.
    lock(at(0.035, 0.094, 0.062), at(-0.03, 0.062, 0.1), 0.026, 0.02),
    lock(at(-0.03, 0.062, 0.1), at(-0.078, 0.026, 0.074), 0.02, 0.01),
    lock(at(0.04, 0.094, 0.06), at(0.076, 0.045, 0.08), 0.024, 0.012),
    // Side locks in front of the ears.
    both(0.001, (s) => lock(at(s * 0.097, 0.03, 0.04), at(s * 0.099, -0.05, 0.042), 0.017, 0.006)),
    lock(at(-0.05, -0.05, -0.085), at(0.05, -0.05, -0.085), 0.03, 0.03),
  );
  const bun = (s: 1 | -1) => ellipsoid(at(s * 0.088, 0.128, -0.02), size(0.056, 0.055, 0.055));
  const hairAll = (px: number, py: number, pz: number) =>
    smoothMin(hair(px, py, pz), Math.min(bun(1)(px, py, pz), bun(-1)(px, py, pz)), 0.008);
  const sleeve = (s: 1 | -1) =>
    blend(
      0.004,
      limb([s * sx * 0.75, y - 0.012, 0], [s * (sx + arm), y - 0.01, 0], 0.083, 0.066),
      limb([s * (sx + arm), y - 0.01, 0], [s * (reach - 0.055), y - 0.004, 0], 0.066, 0.056),
    );
  const torso = blend(
    0.09,
    limb([0, 0.12, 0], [0, y - 0.11, 0], 0.186, 0.16, 0.77),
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
        ring([s * (reach - 0.035), y - 0.003, 0], "x", 0.05, 0.022),
        limb([s * reach - 0.2, y, 0], [s * reach + 0.2, y, 0], 0.03, 0.03),
      ),
    ),
    // Stripe down the outside of each leg.
    both(0.001, (s) =>
      blend(
        0.01,
        limb(
          [s * (hx * 0.76 + 0.101), -0.08, 0],
          [s * (hx * 1.02 + 0.087), -thigh, 0.004],
          0.006,
          0.006,
          2.6,
        ),
        limb(
          [s * (hx * 1.02 + 0.087), -thigh, 0.004],
          [s * (hx * 1.06 + 0.097), ankleY + 0.055, 0],
          0.006,
          0.006,
          2.6,
        ),
      ),
    ),
    // Ribbed hem of the hoodie.
    (x, yy, z) =>
      hypotBox(Math.hypot(x, z / 0.74) - 0.186, Math.abs(yy + 0.022) - 0.02) * 0.74 - 0.01,
    both(0.001, (s) =>
      limb([s * 0.032, y - 0.03, 0.13], [s * 0.037, y - 0.16, 0.15], 0.0075, 0.0095),
    ),
  );
  // Wide trousers that fall over the shoe.
  const leg = (s: 1 | -1) =>
    blend(
      0.01,
      limb([s * hx * 0.74, -0.04, 0], [s * hx * 1.02, -thigh, 0.004], 0.104, 0.09),
      limb([s * hx * 1.02, -thigh, 0.004], [s * hx * 1.06, ankleY + 0.1, 0], 0.09, 0.1),
    );
  const legs = both(0.004, leg);
  const seat = ellipsoid([0, -0.02, -0.004], [0.15, 0.105, 0.112]);
  const pants: Sdf = (x, yy, z) =>
    // Cut straight at the hem.
    Math.max(smoothMin(legs(x, yy, z), seat(x, yy, z), 0.06), ankleY + 0.045 - yy);
  const shoe = (s: 1 | -1) =>
    blend(
      0.03,
      limb([s * hx, ankleY + 0.03, -0.01], [s * hx, ankleY - 0.02, -0.014], 0.054, 0.056),
      limb([s * hx, ankleY - 0.018, 0.03], [s * (hx + 0.01), ankleY - 0.026, 0.125], 0.056, 0.056),
    );
  // Platform sole.
  const soleBox = (s: 1 | -1): Sdf => {
    const line = limb([s * hx, 0, -0.022], [s * (hx + 0.01), 0, 0.132], 0.062, 0.066);
    return (x, yy, z) =>
      hypotBox(line(x, 0, z) + 0.01, Math.abs(yy - (ankleY - 0.063)) - 0.012) - 0.01;
  };
  const floor = ankleY - 0.05;
  const shoes: Sdf = (x, yy, z) =>
    Math.max(Math.min(shoe(1)(x, yy, z), shoe(-1)(x, yy, z)), floor - yy);
  const headBones: BodyBone[] = ["head"];
  const feet: BodyBone[] = ["leftFoot", "rightFoot"];
  return [
    {
      name: "skin",
      sdf: face,
      min: [-reach - 0.22, ankleY - 0.06, -0.16],
      max: [reach + 0.22, y + 0.42, 0.19],
    },
    {
      name: "hair",
      sdf: hairAll,
      min: [-0.22, y + 0.08, -0.2],
      max: [0.22, y + 0.53, 0.2],
      bones: headBones,
    },
    { name: "top", sdf: top, min: [-reach, -0.13, -0.19], max: [reach, y + 0.14, 0.18] },
    {
      name: "trim",
      sdf: trim,
      min: [-reach - 0.03, ankleY, -0.17],
      max: [reach + 0.03, y + 0.07, 0.17],
    },
    { name: "pants", sdf: pants, min: [-0.27, ankleY, -0.15], max: [0.27, 0.13, 0.15] },
    {
      name: "shoes",
      sdf: shoes,
      min: [-0.23, ankleY - 0.1, -0.12],
      max: [0.23, ankleY + 0.1, 0.22],
      bones: feet,
    },
    {
      name: "soles",
      sdf: (x, a, z) => Math.min(soleBox(1)(x, a, z), soleBox(-1)(x, a, z)),
      min: [-0.23, ankleY - 0.1, -0.12],
      max: [0.23, ankleY - 0.03, 0.22],
      bones: feet,
    },
  ];
}

/** Distance to a rounded box corner from the two distances to its faces. */
const hypotBox = (a: number, b: number) =>
  Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0));

/** Up to four bones per vertex, weighted by how close their line is. */
function bind(mesh: SurfaceMesh, only?: BodyBone[]) {
  const count = mesh.positions.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const bones = only ?? BODY_BONES;
  const lines = bones.map((b) => limb(...INFLUENCE[b], 0, 0));
  const ids = bones.map((b) => BODY_BONES.indexOf(b));
  const sides = bones.map((b) => (b.startsWith("left") ? 1 : b.startsWith("right") ? -1 : 0));
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [
      mesh.positions[3 * i]!,
      mesh.positions[3 * i + 1]!,
      mesh.positions[3 * i + 2]!,
    ];
    const near: { bone: number; w: number }[] = [];
    for (let b = 0; b < lines.length; b++) {
      // A limb never pulls on the other side of the body.
      // The change-over is soft, so the crotch stretches instead of tearing.
      const own =
        bones[b] === "head"
          ? 1 + 400 * Math.max(0, y - chestY - 0.07)
          : sides[b] === 0
            ? 1
            : Math.max(0, Math.min(1, 0.5 + (sides[b]! * x) / 0.08));
      if (own > 0) near.push({ bone: ids[b]!, w: own / (lines[b]!(x, y, z) + 0.014) ** 4 });
    }
    near.sort((p, q) => q.w - p.w);
    near.length = Math.min(4, near.length);
    let sum = 0;
    for (const n of near) sum += n.w;
    near.forEach(({ bone, w }, k) => {
      skinIndex[4 * i + k] = bone;
      skinWeight[4 * i + k] = w / sum;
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
