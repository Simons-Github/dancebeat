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
  Vector3,
} from "three";

import { COACH3D } from "@/theme";
import { HEAD_Y, REST, RIG, buildBody, type BodyPart, type PartName, type RigBone } from "./body";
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

  private material(name: PartName | "lens" | "phones" | "lips"): MeshStandardMaterial {
    const look = COACH3D.material[name];
    const m = new MeshPhysicalMaterial({
      roughness: look.roughness,
      metalness: look.metalness,
      clearcoat: look.clearcoat,
      clearcoatRoughness: 0.25,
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
    const head = this.bones[RIG.indexOf("head")]!;
    const y = HEAD_Y - 0.07;
    const add = (g: BufferGeometry, material: MeshStandardMaterial, at: Vector3, turn = 0) => {
      const m = new Mesh(g, material);
      m.position.copy(at);
      m.rotation.y = turn;
      m.castShadow = true;
      head.add(m);
      this.own.push(g);
      return m;
    };
    const lens = this.material("lens");
    const phones = this.material("phones");
    for (const s of [1, -1]) {
      const g = new ExtrudeGeometry(star(5, 0.049, 0.028), {
        depth: 0.006,
        bevelSize: 0.006,
        bevelThickness: 0.005,
        bevelSegments: 3,
      });
      add(g, lens, new Vector3(s * 0.045, y + 0.03, 0.113), s * 0.3);
      add(new SphereGeometry(0.04, 24, 16).scale(0.55, 1, 1), phones, new Vector3(s * 0.112, y, 0));
    }
    add(
      new CapsuleGeometry(0.005, 0.03, 4, 8).rotateZ(Math.PI / 2),
      lens,
      new Vector3(0, y + 0.036, 0.121),
    );
    // A small smile.
    add(
      new TorusGeometry(0.02, 0.0036, 8, 20, Math.PI * 0.8).rotateZ(Math.PI * 1.1).rotateX(0.25),
      this.material("lips"),
      new Vector3(0, y - 0.046, 0.1065),
    );
    add(
      new TorusGeometry(0.124, 0.011, 10, 40, Math.PI).scale(0.93, 1.16, 1),
      phones,
      new Vector3(0, y + 0.006, -0.002),
    );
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
    set("lens", b.clone().lerp(new Color(COACH3D.ink), 0.35));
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
