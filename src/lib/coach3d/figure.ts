import {
  Bone,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  DoubleSide,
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
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
} from "three";

import { COACH3D } from "@/theme";
import { blinkAt, cheerAt, cheerStart } from "./face";
import { HEAD_SCALE, HEAD_Y, REST, RIG, type PartName, type RigBone } from "./body";
import { sharedBody, sharedModel } from "./sharedBody";
import { GLOW_JOINTS, type GlowJoint } from "./joints";
import type { Joints, MotionSample } from "./motion";
import { createRigPose, poseRig } from "./rig";
import { Swing } from "./swing";
import { tintViolet } from "./tint";

export interface FigureColors {
  accent: string;
  secondary: string;
}

let sharedGlow: CanvasTexture | null = null;

/** Soft round light, shared by all figures. */
function glowTexture(): CanvasTexture {
  if (sharedGlow) return sharedGlow;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  sharedGlow = new CanvasTexture(canvas);
  return sharedGlow;
}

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

type ModelMaterial = keyof typeof COACH3D.model;

/** What a model material may set besides its color. */
interface Look {
  color: string;
  mix?: readonly [string, number];
  /** Which of the model's pictures the part wears. */
  maps?: "all" | "color";
  roughness: number;
  metalness?: number;
  clearcoat?: number;
  sheen?: number;
  opacity?: number;
  env?: number;
  glow?: number;
  double?: boolean;
}

/** Parts that swing, with the offset of their tip from the joint in the rest pose. */
const SWINGING: [RigBone, [number, number, number]][] = [
  ["leftBun", [0.07, 0.07, -0.02]],
  ["rightBun", [-0.07, 0.07, -0.02]],
  ["leftStrand", [0.01, -0.22, 0.02]],
  ["rightStrand", [-0.01, -0.22, 0.02]],
];

/**
 * The dancing figure on a shared skeleton: the rigged model, or, if that could not be
 * loaded, the toy figure generated in code with its glasses and headphones.
 */
export class Figure {
  readonly group = new Group();
  private readonly bones: Bone[];
  private readonly rig = createRigPose();
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private readonly glow = new Map<GlowJoint, Sprite>();
  private readonly glowColor = new Color();
  private readonly own: { dispose(): void }[] = [];
  private readonly rest: typeof REST;
  /** `model`: loaded from coach.glb; `code`: the stand-in. */
  readonly kind: "model" | "code";
  private readonly swings: { bone: RigBone; tip: Vector3; swing: Swing }[] = [];
  private lastMs = 0;
  /** The eyelids of the model; hidden while the eyes are open. */
  private lids: SkinnedMesh | null = null;
  private readonly blinkOffsetMs = Math.random() * 20_000;
  /** The part of the face around the mouth that can beam. */
  private mouth: SkinnedMesh | null = null;
  private cheeredMs = -Infinity;
  private readonly tints: ((accent: Color) => void)[] = [];
  /** Joint positions of the last `update`. */
  joints: Joints | null = null;

  constructor(colors: FigureColors) {
    const model = sharedModel();
    this.kind = model ? "model" : "code";
    this.rest = model?.rest ?? REST;
    this.bones = RIG.map((name) => {
      const b = new Bone();
      b.name = name;
      b.position.set(...this.rest[name]);
      b.updateMatrixWorld(true);
      return b;
    });
    // The model brings its own bind matrices: its mesh is stored in an A-pose.
    const inverses = this.bones.map((b) =>
      model ? model.bind[b.name as RigBone] : new Matrix4().copy(b.matrixWorld).invert(),
    );
    const skeleton = new Skeleton(this.bones, inverses);
    this.group.add(...this.bones);
    const parts: [BufferGeometry, MeshStandardMaterial, string?][] = model
      ? model.parts.map((p) => [p.geometry, this.modelMaterial(p.name as ModelMaterial), p.name])
      : sharedBody().map((part) => {
          const g = new BufferGeometry();
          g.setAttribute("position", new BufferAttribute(part.positions, 3));
          g.setAttribute("normal", new BufferAttribute(part.normals, 3));
          g.setAttribute("skinIndex", new BufferAttribute(part.skinIndex, 4));
          g.setAttribute("skinWeight", new BufferAttribute(part.skinWeight, 4));
          g.setIndex(new BufferAttribute(part.indices, 1));
          return [g, this.material(part.name)];
        });
    for (const [g, material, name] of parts) {
      const mesh = new SkinnedMesh(g, material);
      mesh.bind(skeleton, new Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      if (name === "mouth") this.mouth = mesh;
      if (name === "lid") {
        this.lids = mesh;
        mesh.castShadow = false;
        mesh.visible = false;
      }
      this.group.add(mesh);
      // The model's geometry is shared; disposing only frees its GPU buffers until the next use.
      this.own.push(g);
    }
    this.own.push(skeleton);
    if (model) {
      const { stiffness, damping, maxRad } = COACH3D.swing;
      for (const [bone, tip] of SWINGING)
        this.swings.push({
          bone,
          tip: new Vector3(...tip),
          swing: new Swing(stiffness, damping, maxRad),
        });
    } else this.accessories();
    this.setColors(colors);
  }

  private modelMaterial(name: ModelMaterial): MeshStandardMaterial {
    const found = this.materials.get(name);
    if (found) return found;
    const look: Look = COACH3D.model[name];
    if (!look) throw new Error(`unknown material ${name}`);
    const m = new MeshPhysicalMaterial({
      roughness: look.roughness,
      metalness: look.metalness ?? 0,
      clearcoat: look.clearcoat ?? 0,
      clearcoatRoughness: 0.25,
      sheen: look.sheen ?? 0,
      sheenRoughness: 0.5,
      envMapIntensity: look.env ?? 1,
    });
    if (look.opacity !== undefined) {
      m.transparent = true;
      m.opacity = look.opacity;
      m.depthWrite = false;
    }
    if (look.double) m.side = DoubleSide;
    const textures = sharedModel()?.textures;
    if (look.maps && textures) {
      m.map = textures.color;
      if (look.maps === "all") {
        m.normalMap = textures.normal;
        // The model has no tangents; three derives them, mirrored against glTF.
        m.normalScale.set(1, -1);
        m.roughnessMap = textures.orm;
        m.metalnessMap = textures.orm;
      }
      this.tints.push(tintViolet(m));
    }
    this.materials.set(name, m);
    this.own.push(m);
    return m;
  }

  private material(
    name: PartName | "lens" | "frame" | "phones" | "lips" | "teeth" | "print" | "eye",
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
    if (name === "lens") {
      // Tinted glass: the eyes stay visible.
      m.transparent = true;
      m.opacity = COACH3D.lensOpacity;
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
    const eye = this.material("eye");
    const shine = this.material("teeth");
    for (const s of [1, -1]) {
      // Eye, its highlight and a brow, seen through the tinted glass.
      onHead(
        new SphereGeometry(0.0135, 20, 14).scale(0.86, 1.25, 0.4),
        eye,
        [s * 0.038, 0.006, 0.0995],
        s * 0.3,
      );
      onHead(new SphereGeometry(0.0042, 10, 8), shine, [s * 0.038 + 0.004, 0.0135, 0.1045]);
      onHead(
        new TorusGeometry(0.022, 0.0034, 8, 16, Math.PI * 0.55)
          .rotateZ(Math.PI * 0.225)
          .scale(1, 0.6, 1),
        eye,
        [s * 0.042, 0.036, 0.096],
        s * 0.3,
      );
      onHead(
        new SphereGeometry(0.033, 28, 18).scale(1.14, 0.94, 0.22),
        lens,
        [s * 0.041, 0.008, 0.101],
        s * 0.3,
      );
      onHead(
        new TorusGeometry(0.033, 0.005, 12, 40).scale(1.14, 0.94, 1),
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
    onHead(
      bend(new ExtrudeGeometry(smile, flat).scale(1.3, 1.25, 1), 7),
      mouth,
      [0, -0.052, 0.1035],
    );
    const teeth = new Shape();
    teeth.moveTo(-0.0235, -0.0015);
    teeth.quadraticCurveTo(0, -0.0068, 0.0235, -0.0015);
    teeth.quadraticCurveTo(0.018, -0.0095, 0.012, -0.011);
    teeth.quadraticCurveTo(0, -0.0135, -0.012, -0.011);
    teeth.quadraticCurveTo(-0.018, -0.0095, -0.0235, -0.0015);
    onHead(
      bend(new ExtrudeGeometry(teeth, flat).scale(1.3, 1.25, 1), 7),
      shine,
      [0, -0.052, 0.1047],
    );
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
    add("chest", print, this.material("print"), [0, -0.235, 0.14]);
  }

  setColors({ accent, secondary }: FigureColors) {
    const a = new Color(accent);
    const white = new Color(COACH3D.white);
    const set = (name: string, c: Color) => this.materials.get(name)?.color.copy(c);
    const b = new Color(secondary);
    this.glowColor.copy(b).lerp(white, 0.35);
    for (const m of this.glow.values()) m.material.color.copy(this.glowColor);
    if (this.kind === "model") {
      for (const tint of this.tints) tint(a);
      for (const [name, m] of this.materials) {
        const look: Look = COACH3D.model[name as ModelMaterial];
        const song = look.color === "accent" ? a : look.color === "secondary" ? b : null;
        m.color.copy(song ?? new Color(look.color));
        if (look.mix) m.color.lerp(new Color(look.mix[0]), look.mix[1]);
        if (look.glow) m.emissive.copy(m.color).multiplyScalar(look.glow);
      }
      return;
    }
    set("skin", new Color(COACH3D.skin));
    set("hair", b.clone().lerp(white, 0.15));
    set("top", a);
    set("trim", a.clone().lerp(white, 0.6));
    set("pants", a.clone().lerp(new Color(COACH3D.denim), 0.94));
    set("lips", new Color(COACH3D.lips));
    set("shoes", white);
    set("soles", b);
    set("lens", b.clone().lerp(white, 0.2));
    set("eye", new Color(COACH3D.ink));
    set("frame", b);
    set("print", b);
    set("teeth", white);
    set("phones", a.clone().lerp(white, 0.8));
  }

  /** Lights up joints, 0..1. Joints without an entry go dark. */
  setGlow(levels: Partial<Record<GlowJoint, number>>) {
    for (const joint of GLOW_JOINTS) {
      const level = levels[joint] ?? 0;
      let m = this.glow.get(joint);
      if (!m) {
        if (level <= 0) continue;
        m = new Sprite(
          new SpriteMaterial({
            map: glowTexture(),
            color: this.glowColor,
            transparent: true,
            blending: AdditiveBlending,
            depthTest: false,
            depthWrite: false,
          }),
        );
        m.renderOrder = 5;
        this.own.push(m.material);
        this.glow.set(joint, m);
        this.group.add(m);
        if (this.joints) m.position.set(...this.joints[joint]);
      }
      m.visible = level > 0.02;
      m.material.opacity = level * COACH3D.glow.opacity;
      m.scale.setScalar(COACH3D.glow.radius * 2 * (0.7 + 0.5 * level));
    }
  }

  /** How far the lids are closed, 0..1. */
  setBlink(closed: number) {
    if (!this.lids) return;
    this.lids.visible = closed > 0.01;
    this.lids.morphTargetInfluences![0] = closed;
  }

  /** Beams for a moment, after a great move. */
  cheer(nowMs = performance.now()) {
    this.cheeredMs = cheerStart(nowMs, this.cheeredMs);
  }

  /** How much the coach beams, 0..1. */
  setCheer(level: number) {
    const influences = this.mouth?.morphTargetInfluences;
    if (influences) influences[0] = level;
  }

  /** `nowMs`: only for hair and face, which are decoration and not part of the dance. */
  update(sample: MotionSample, nowMs = performance.now()) {
    this.setBlink(blinkAt(nowMs, this.blinkOffsetMs));
    this.setCheer(cheerAt(nowMs - this.cheeredMs));
    this.joints = poseRig(this.rig, sample, this.rest, this.kind === "model");
    const dt = Math.max(0, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    for (const { bone, tip, swing } of this.swings) {
      const { pos, rot } = this.rig[bone];
      const target = tip.clone().applyQuaternion(rot).add(pos);
      rot.premultiply(swing.step(pos, target, dt));
    }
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
