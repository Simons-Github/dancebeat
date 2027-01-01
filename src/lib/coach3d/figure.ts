import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ExtrudeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
} from "three";

import { COACH3D } from "@/theme";
import {
  HEAD_SCALE,
  HEAD_Y,
  REST,
  RIG,
  buildBody,
  type BodyPart,
  type PartName,
  type RigBone,
} from "./body";
import type { Joints, MotionSample } from "./motion";
import { createRigPose, poseRig } from "./rig";

export interface FigureColors {
  accent: string;
  secondary: string;
}

/** Joints that can light up; named like the joints in `Joints`. */
export const GLOW_JOINTS = [
  "leftShoulder",
  "rightShoulder",
  "leftElbow",
  "rightElbow",
  "leftHip",
  "rightHip",
  "leftKnee",
  "rightKnee",
] as const;
export type GlowJoint = (typeof GLOW_JOINTS)[number];

let sharedBody: BodyPart[] | null = null;

function star(points: number, outer: number, inner: number): Shape {
  const s = new Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = Math.PI / 2 + (i * Math.PI) / points;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}

/**
 * The dancing figure: one skinned mesh per garment on a shared skeleton, plus glasses and
 * headphones on the head. `ghost` draws it as a translucent second body (the player in the replay).
 */
export class Figure {
  readonly group = new Group();
  private readonly bones: Bone[];
  private readonly rig = createRigPose();
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private readonly glow = new Map<GlowJoint, Mesh<SphereGeometry, MeshStandardMaterial>>();
  private readonly own: { dispose(): void }[] = [];
  /** Joint positions of the last `update`. */
  joints: Joints | null = null;

  constructor(
    colors: FigureColors,
    private readonly ghost = false,
  ) {
    sharedBody ??= buildBody();
    this.bones = RIG.map((name) => {
      const b = new Bone();
      b.name = name;
      b.position.set(...REST[name]);
      b.updateMatrixWorld(true);
      return b;
    });
    const inverses = this.bones.map((b) => new Matrix4().copy(b.matrixWorld).invert());
    const skeleton = new Skeleton(this.bones, inverses);
    this.group.add(...this.bones);
    for (const part of sharedBody) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(part.positions, 3));
      g.setAttribute("normal", new BufferAttribute(part.normals, 3));
      g.setAttribute("skinIndex", new BufferAttribute(part.skinIndex, 4));
      g.setAttribute("skinWeight", new BufferAttribute(part.skinWeight, 4));
      g.setIndex(new BufferAttribute(part.indices, 1));
      const mesh = new SkinnedMesh(g, this.material(part.name));
      mesh.bind(skeleton, new Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = !ghost;
      mesh.receiveShadow = !ghost;
      this.group.add(mesh);
      this.own.push(g);
    }
    this.own.push(skeleton);
    if (!ghost) this.accessories();
    this.setColors(colors);
  }

  private material(
    name: PartName | "lens" | "frame" | "phones" | "lips" | "teeth" | "print",
  ): MeshStandardMaterial {
    const look = COACH3D.material[name];
    const m = new MeshPhysicalMaterial({
      roughness: look.roughness,
      metalness: look.metalness,
      clearcoat: look.clearcoat,
      clearcoatRoughness: 0.25,
      sheen: look.sheen,
      sheenRoughness: 0.5,
    });
    if (this.ghost) {
      m.transparent = true;
      m.opacity = COACH3D.ghostOpacity;
      m.depthWrite = false;
    }
    this.materials.set(name, m);
    this.own.push(m);
    return m;
  }

  private accessories() {
    const add = (
      bone: RigBone,
      g: BufferGeometry,
      material: MeshStandardMaterial,
      at: [number, number, number],
      turn = 0,
    ) => {
      const m = new Mesh(g, material);
      m.position.set(...at);
      m.rotation.y = turn;
      m.castShadow = true;
      this.bones[RIG.indexOf(bone)]!.add(m);
      this.own.push(g);
    };
    // Head parts are laid out around the middle of the unscaled head, like in body.ts.
    const H = HEAD_SCALE;
    const onHead = (
      g: BufferGeometry,
      material: MeshStandardMaterial,
      [x, y, z]: [number, number, number],
      turn = 0,
    ) =>
      add("head", g.scale(H, H, H), material, [x * H, HEAD_Y - 0.07 + y * H, 0.012 + z * H], turn);

    const lens = this.material("lens");
    const frame = this.material("frame");
    const phones = this.material("phones");
    const mouth = this.material("lips");
    for (const s of [1, -1]) {
      onHead(
        new SphereGeometry(0.031, 28, 18).scale(1.14, 0.94, 0.2),
        lens,
        [s * 0.041, 0.008, 0.101],
        s * 0.3,
      );
      onHead(
        new TorusGeometry(0.031, 0.0052, 12, 40).scale(1.14, 0.94, 1),
        frame,
        [s * 0.041, 0.008, 0.103],
        s * 0.3,
      );
      // Temple arm and eyebrow.
      onHead(
        new CapsuleGeometry(0.0035, 0.07, 4, 8).rotateX(Math.PI / 2),
        frame,
        [s * 0.09, 0.012, 0.046],
        s * 0.24,
      );
      onHead(new SphereGeometry(0.036, 24, 16).scale(0.6, 1, 1), phones, [s * 0.112, -0.012, 0]);
      onHead(new TorusGeometry(0.022, 0.005, 10, 28).rotateY(Math.PI / 2), frame, [
        s * 0.131,
        -0.012,
        0,
      ]);
    }
    onHead(new CapsuleGeometry(0.0042, 0.014, 4, 8).rotateZ(Math.PI / 2), frame, [0, 0.012, 0.11]);
    // Open smile with a row of teeth.
    const smile = new Shape();
    smile.moveTo(-0.027, 0);
    smile.quadraticCurveTo(0, -0.006, 0.027, 0);
    smile.bezierCurveTo(0.022, -0.03, -0.022, -0.03, -0.027, 0);
    const bend = (g: BufferGeometry, k: number) => {
      // Lay the flat shape around the front of the face.
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - p.getX(i) ** 2 * k + p.getY(i) * 0.3);
      g.computeVertexNormals();
      return g;
    };
    const flat = { depth: 0.004, bevelEnabled: false, curveSegments: 20, steps: 1 };
    onHead(bend(new ExtrudeGeometry(smile, flat), 7), mouth, [0, -0.052, 0.1035]);
    const teeth = new Shape();
    teeth.moveTo(-0.0235, -0.0015);
    teeth.quadraticCurveTo(0, -0.0068, 0.0235, -0.0015);
    teeth.quadraticCurveTo(0.018, -0.0095, 0.012, -0.011);
    teeth.quadraticCurveTo(0, -0.0135, -0.012, -0.011);
    teeth.quadraticCurveTo(-0.018, -0.0095, -0.0235, -0.0015);
    onHead(bend(new ExtrudeGeometry(teeth, flat), 7), this.material("teeth"), [0, -0.052, 0.1047]);
    onHead(
      new TorusGeometry(0.122, 0.0105, 12, 48, Math.PI).scale(0.95, 1.13, 1),
      phones,
      [0, -0.005, -0.012],
    );

    // Star print on the chest.
    const print = new ExtrudeGeometry(star(5, 0.058, 0.03), {
      depth: 0.004,
      bevelSize: 0.006,
      bevelThickness: 0.003,
      bevelSegments: 2,
    });
    add("chest", print, this.material("print"), [0, -0.235, 0.124]);
  }

  setColors({ accent, secondary }: FigureColors) {
    const a = new Color(accent);
    const white = new Color(COACH3D.white);
    const set = (name: string, c: Color) => this.materials.get(name)?.color.copy(c);
    if (this.ghost) {
      for (const m of this.materials.values()) {
        m.color.copy(white);
        m.emissive.copy(new Color(secondary));
        m.emissiveIntensity = 0.5;
      }
      return;
    }
    const b = new Color(secondary);
    set("skin", new Color(COACH3D.skin));
    set("hair", b.clone().lerp(white, 0.15));
    set("top", a);
    set("trim", a.clone().lerp(new Color(COACH3D.ink), 0.22));
    set("pants", a.clone().lerp(new Color(COACH3D.denim), 0.94));
    set("lips", new Color(COACH3D.lips));
    set("shoes", white);
    set("soles", b);
    set("lens", new Color(COACH3D.ink));
    set("frame", b);
    set("print", b);
    set("teeth", white);
    set("phones", a.clone().lerp(white, 0.8));
  }

  /** Lights up joints in a colour; null switches one off. Missing entries stay as they are. */
  setGlow(levels: Partial<Record<GlowJoint, string | null>>) {
    for (const [joint, color] of Object.entries(levels) as [GlowJoint, string | null][]) {
      let m = this.glow.get(joint);
      if (!m) {
        if (!color) continue;
        const g = new SphereGeometry(0.1, 20, 14);
        const mat = new MeshStandardMaterial({
          transparent: true,
          opacity: 0.55,
          depthTest: false,
        });
        m = new Mesh(g, mat);
        m.renderOrder = 5;
        this.own.push(g, mat);
        this.glow.set(joint, m);
        this.group.add(m);
      }
      m.visible = color !== null;
      if (color) {
        m.material.color.set(color);
        m.material.emissive.set(color);
        m.material.emissiveIntensity = 0.9;
      }
    }
  }

  update(sample: MotionSample) {
    this.joints = poseRig(this.rig, sample);
    this.bones.forEach((b, i) => {
      const { pos, rot } = this.rig[RIG[i] as RigBone];
      b.position.copy(pos);
      b.quaternion.copy(rot);
    });
    for (const [joint, m] of this.glow) m.position.set(...this.joints[joint]);
  }

  dispose() {
    this.group.removeFromParent();
    for (const o of this.own) o.dispose();
  }
}
