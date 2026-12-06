// AIST++ camera model (pinhole with OpenCV distortion) and the ground truth it yields: the
// mocap joints as 2D landmarks of one video, in the layout MediaPipe uses. Pure logic.
import { COCO_TO_MEDIAPIPE } from "../../src/lib/aist.ts";
import type { Landmark } from "../../src/lib/types.ts";

export type Vec3 = readonly [number, number, number];

export interface Camera {
  name: string;
  size: [number, number];
  /** 3x3 intrinsics. */
  matrix: number[][];
  /** OpenCV order k1, k2, p1, p2, k3. */
  distortions: number[];
  /** Rodrigues vector, world to camera. */
  rotation: number[];
  /** World to camera, in the world's unit (cm). */
  translation: number[];
}

export function rotate(rodrigues: readonly number[], p: Vec3): Vec3 {
  const [rx = 0, ry = 0, rz = 0] = rodrigues;
  const angle = Math.hypot(rx, ry, rz);
  if (angle === 0) return p;
  const k: Vec3 = [rx / angle, ry / angle, rz / angle];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dot = k[0] * p[0] + k[1] * p[1] + k[2] * p[2];
  const cross: Vec3 = [
    k[1] * p[2] - k[2] * p[1],
    k[2] * p[0] - k[0] * p[2],
    k[0] * p[1] - k[1] * p[0],
  ];
  const at = (i: 0 | 1 | 2) => p[i] * cos + cross[i] * sin + k[i] * dot * (1 - cos);
  return [at(0), at(1), at(2)];
}

/** Pixel position of a world point; null if it is behind the camera. */
export function projectPoint(camera: Camera, world: Vec3): [number, number] | null {
  const r = rotate(camera.rotation, world);
  const [tx = 0, ty = 0, tz = 0] = camera.translation;
  const z = r[2] + tz;
  if (!(z > 0)) return null;
  const x = (r[0] + tx) / z;
  const y = (r[1] + ty) / z;
  const [k1 = 0, k2 = 0, p1 = 0, p2 = 0, k3 = 0] = camera.distortions;
  const r2 = x * x + y * y;
  const radial = 1 + r2 * (k1 + r2 * (k2 + r2 * k3));
  const xd = x * radial + 2 * p1 * x * y + p2 * (r2 + 2 * x * x);
  const yd = y * radial + p1 * (r2 + 2 * y * y) + 2 * p2 * x * y;
  const [fx = 0, skew = 0, cx = 0] = camera.matrix[0] ?? [];
  const [, fy = 0, cy = 0] = camera.matrix[1] ?? [];
  return [fx * xd + skew * yd + cx, fy * yd + cy];
}

/**
 * One mocap frame as 33 normalized MediaPipe landmarks of this camera's image. Landmarks
 * without a COCO joint, and joints the mocap lacks, get visibility 0.
 */
export function groundTruthLandmarks(camera: Camera, joints: readonly (Vec3 | null)[]): Landmark[] {
  const out: Landmark[] = Array.from({ length: 33 }, () => [0, 0, 0] as Landmark);
  for (const [coco, mediapipe] of COCO_TO_MEDIAPIPE) {
    const joint = joints[coco];
    const pixel = joint ? projectPoint(camera, joint) : null;
    if (pixel) out[mediapipe] = [pixel[0] / camera.size[0], pixel[1] / camera.size[1], 1];
  }
  return out;
}
