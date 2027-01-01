import {
  BufferAttribute,
  Matrix4,
  SkinnedMesh,
  SRGBColorSpace,
  Texture,
  Vector3,
  type BufferGeometry,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { Vec3 } from "../skeleton";
import { RIG, type RigBone } from "./body";

const TEXTURES = ["color", "normal", "orm"] as const;
type TextureName = (typeof TEXTURES)[number];

/**
 * The coach model (rigged by scripts/coach/blender/meshy.py): one skinned part per material on
 * joints without rotation, so the rest pose is the identity like in `poseRig`. The mesh itself
 * is stored in an A-pose; `bind` carries each vertex onto the app's skeleton.
 */
export interface CoachGeometry {
  parts: { name: string; geometry: BufferGeometry }[];
  rest: Record<RigBone, Vec3>;
  /** Inverse bind matrix of each bone. */
  bind: Record<RigBone, Matrix4>;
  images: Record<TextureName, Blob>;
}

export interface CoachModel extends CoachGeometry {
  textures: Record<TextureName, Texture>;
}

/** A connection that never answers must not keep the coach away for ever. */
const TIMEOUT_MS = 15_000;

/** Reads the model file without decoding its pictures; throws if it does not fit the rig. */
export async function parseCoachModel(data: ArrayBuffer): Promise<CoachGeometry> {
  const gltf = await new GLTFLoader().parseAsync(data, "");
  gltf.scene.updateMatrixWorld(true);
  const rest: Partial<Record<RigBone, Vec3>> = {};
  const bind: Partial<Record<RigBone, Matrix4>> = {};
  const parts: CoachGeometry["parts"] = [];
  gltf.scene.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    const ids = o.skeleton.bones.map((bone, i) => {
      const name = bone.name as RigBone;
      const id = RIG.indexOf(name);
      if (id < 0) throw new Error(`unknown bone ${bone.name}`);
      const p = bone.getWorldPosition(new Vector3());
      rest[name] = [p.x, p.y, p.z];
      bind[name] = o.skeleton.boneInverses[i]!.clone();
      return id;
    });
    const joints = o.geometry.getAttribute("skinIndex");
    const remapped = new Uint8Array(joints.count * 4);
    for (let i = 0; i < joints.count; i++)
      for (let k = 0; k < 4; k++) remapped[4 * i + k] = ids[joints.getComponent(i, k)]!;
    o.geometry.setAttribute("skinIndex", new BufferAttribute(remapped, 4));
    const material = Array.isArray(o.material) ? o.material[0]! : o.material;
    parts.push({ name: material.name, geometry: o.geometry });
  });
  const missing = RIG.filter((b) => !rest[b]);
  if (parts.length === 0 || missing.length > 0) throw new Error("incomplete coach model");

  const described = (gltf.parser.json.images ?? []) as {
    name: string;
    mimeType: string;
    bufferView: number;
  }[];
  const images: Partial<Record<TextureName, Blob>> = {};
  for (const name of TEXTURES) {
    const image = described.find((i) => i.name === name);
    if (!image) throw new Error(`coach model without its ${name} picture`);
    const bytes = (await gltf.parser.getDependency("bufferView", image.bufferView)) as ArrayBuffer;
    images[name] = new Blob([bytes], { type: image.mimeType });
  }
  return {
    parts,
    rest: rest as Record<RigBone, Vec3>,
    bind: bind as Record<RigBone, Matrix4>,
    images: images as Record<TextureName, Blob>,
  };
}

async function decode(blob: Blob, name: TextureName): Promise<Texture> {
  // Some browsers refuse the options; the pictures are opaque, so they come out close enough.
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  }).catch(() => createImageBitmap(blob));
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.anisotropy = 4;
  if (name === "color") texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** From our own origin; the service worker keeps it for offline use. */
export async function loadCoachModel(): Promise<CoachModel> {
  const response = await fetch(`${import.meta.env.BASE_URL}coach/coach.glb`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`coach model: ${response.status}`);
  const model = await parseCoachModel(await response.arrayBuffer());
  const [color, normal, orm] = await Promise.all(TEXTURES.map((n) => decode(model.images[n], n)));
  return { ...model, textures: { color: color!, normal: normal!, orm: orm! } };
}
