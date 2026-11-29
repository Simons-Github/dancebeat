// File access of the benchmark scripts (the other modules are pure).
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { parsePoseTrackFile, type PoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import { clipFromTrack, type Clip } from "./clips.ts";

export const root = path.resolve(import.meta.dirname, "../..");

/**
 * "old": the six standing genres of the benchmark of Etappe 16a. "extra": the other genres,
 * only read on request (Etappe 16b-v2).
 */
export type TrackSet = "old" | "extra";

export function trackDir(set: TrackSet): string {
  const [variable, fallback] =
    set === "old"
      ? ["DANCEBEAT_AIST_DIR", "Rohdaten/aist"]
      : ["DANCEBEAT_AIST_EXTRA_DIR", "Rohdaten/aist-extra"];
  return path.resolve(root, process.env[variable] ?? fallback);
}

export function loadTracks(set: TrackSet): PoseTrackFile[] {
  const dir = trackDir(set);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".posetrack.json"))
    .sort();
  if (!files.length) throw new Error(`Keine Pose-Spuren in ${dir}`);
  return files.map((f) => parsePoseTrackFile(readFileSync(path.join(dir, f), "utf8")));
}

export const loadClips = (set: TrackSet): Clip[] => loadTracks(set).map(clipFromTrack);
