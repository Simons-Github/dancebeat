// File access of the tracker bench. Third-party data (AIST videos, AIST++ joints and cameras)
// stays outside git: $DANCEBEAT_TRACKER_DIR (default eval-results/tracker, ignored) holds data/
// and runs/, $DANCEBEAT_AIST_JSON_DIR the converted AIST++ keypoints (scripts/aist/convert.py).
import { readFileSync } from "node:fs";
import path from "node:path";

import { AistKeypointsSchema } from "../../src/lib/aist.ts";
import type { Camera, Vec3 } from "./camera.ts";
import clipList from "./clips.json" with { type: "json" };

export const root = path.resolve(import.meta.dirname, "../..");
export const base = path.resolve(
  root,
  process.env["DANCEBEAT_TRACKER_DIR"] ?? "eval-results/tracker",
);
export const dataDir = path.join(base, "data");
export const runsDir = path.join(base, "runs");
export const jointsDir = path.resolve(
  root,
  process.env["DANCEBEAT_AIST_JSON_DIR"] ?? "Rohdaten/aist-json",
);

export const VIEWS = ["c01", "c02", "c09"] as const;
export type View = (typeof VIEWS)[number];

export interface BenchClip {
  /** AIST++ name with camera "cAll". */
  clip: string;
  /** "fresh": third dancers, added for the movement check after "test" had been looked at. */
  split: "dev" | "test" | "fresh";
  genre: string;
  views: View[];
}
export const CLIPS = clipList as BenchClip[];

export const videoName = (clip: string, view: View) => clip.replace("_cAll_", `_${view}_`);
export const videoPath = (clip: string, view: View) =>
  path.join(dataDir, "video", `${videoName(clip, view)}.mp4`);

/** Frame rate of the AIST videos; AIST++ has one set of joints per video frame. */
export const VIDEO_FPS = 60000 / 1001;

export function loadJoints(clip: string): (Vec3 | null)[][] {
  const file = path.join(jointsDir, `${clip}.aist.json`);
  return AistKeypointsSchema.parse(JSON.parse(readFileSync(file, "utf8")))
    .joints as (Vec3 | null)[][];
}

export function loadCamera(clip: string, view: View): Camera {
  const dir = path.join(dataDir, "cameras");
  const line = readFileSync(path.join(dir, "mapping.txt"), "utf8")
    .split("\n")
    .find((l) => l.startsWith(`${clip} `));
  const setting = line?.trim().split(" ")[1];
  if (!setting) throw new Error(`No camera setting for ${clip}`);
  const cameras = JSON.parse(readFileSync(path.join(dir, `${setting}.json`), "utf8")) as Camera[];
  const camera = cameras.find((c) => c.name === view);
  if (!camera) throw new Error(`No camera ${view} in ${setting}`);
  return camera;
}
