import { BufferAttribute, SkinnedMesh, Vector3, type BufferGeometry } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { Vec3 } from "../skeleton";
import { RIG, type RigBone } from "./body";

/**
 * The coach built in Blender (scripts/coach/blender/build.py): one skinned part per material on
 * joints without rotation, so the rest pose is the identity like in `poseRig`.
 */
export interface CoachModel {
  parts: { name: string; geometry: BufferGeometry }[];
  rest: Record<RigBone, Vec3>;
}

/** A connection that never answers must not keep the coach away for ever. */
const TIMEOUT_MS = 15_000;

/** Reads the model file; throws if it does not fit the rig. */
export async function parseCoachModel(data: ArrayBuffer): Promise<CoachModel> {
  const gltf = await new GLTFLoader().parseAsync(data, "");
  gltf.scene.updateMatrixWorld(true);
  const rest: Partial<Record<RigBone, Vec3>> = {};
  const parts: CoachModel["parts"] = [];
  gltf.scene.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    const ids = o.skeleton.bones.map((bone) => {
      const id = RIG.indexOf(bone.name as RigBone);
      if (id < 0) throw new Error(`unknown bone ${bone.name}`);
      const p = bone.getWorldPosition(new Vector3());
      rest[bone.name as RigBone] = [p.x, p.y, p.z];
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
  return { parts, rest: rest as Record<RigBone, Vec3> };
}

/** From our own origin; the service worker keeps it for offline use. */
export async function loadCoachModel(): Promise<CoachModel> {
  const response = await fetch(`${import.meta.env.BASE_URL}coach/coach.glb`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`coach model: ${response.status}`);
  return parseCoachModel(await response.arrayBuffer());
}
