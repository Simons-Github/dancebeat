/**
 * AIST++ pose tracks as clips of the scoring benchmark (Etappe 16a, `bun run ml-bench`). Pure
 * logic; the angles come from the game's own `computeAngles`, so benchmark and live play cannot
 * drift apart.
 */
import { computeAngles, frameAt } from "../../src/lib/pose.ts";
import type { PoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import type { AngleKey, Angles, Frame } from "../../src/lib/types.ts";

export interface Clip {
  name: string;
  /** Two-letter AIST genre, e.g. "HO". */
  genre: string;
  /** Basic dance (shared choreographies) or freestyle. */
  situation: "BM" | "FM";
  dancer: string;
  /** Music piece, e.g. "mHO0". */
  music: string;
  /** Choreography number; shared between dancers only for basic dances. */
  ch: string;
  bpm: number;
  durationMs: number;
  /** One frame per track sample; `landmarks` stay empty, only the angles are used. */
  frames: Frame[];
}

const NAME = /g([A-Z]{2})_s(BM|FM)_c\w+?_d(\d{2})_(m[A-Z]{2}\d)_ch(\d{2})$/;

/** Parts of an AIST clip name (also with the "AIST++ " video prefix), null for anything else. */
export function parseClipName(
  name: string,
): Pick<Clip, "genre" | "situation" | "dancer" | "music" | "ch"> | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, genre, situation, dancer, music, ch] = m;
  return {
    genre: genre!,
    situation: situation as Clip["situation"],
    dancer: dancer!,
    music: music!,
    ch: ch!,
  };
}

export function clipFromTrack(file: PoseTrackFile): Clip {
  const parts = parseClipName(file.video);
  if (!parts) throw new Error(`Kein AIST-Clipname: ${file.video}`);
  // The pair list maps beat n of one clip to beat n of another, counted from clip time 0.
  if (file.beatPhaseMs !== 0) throw new Error(`${file.video}: beatPhaseMs ist nicht 0`);
  const { aspect, samples } = file.track;
  const frames = samples.map((s): Frame => ({
    timeMs: s.timeMs,
    landmarks: [],
    angles: s.landmarks ? computeAngles(s.landmarks, { aspect }) : {},
  }));
  return {
    name: file.video.replace(/^AIST\+\+ /, ""),
    ...parts,
    bpm: file.bpm,
    durationMs: samples.at(-1)?.timeMs ?? 0,
    frames,
  };
}

export const beatMs = (clip: Pick<Clip, "bpm">) => 60_000 / clip.bpm;

/** Angles of a clip at time `t` (interpolated like the game's targets). */
export const anglesAt = (clip: Pick<Clip, "frames">, t: number): Angles =>
  frameAt(clip.frames, t)?.angles ?? {};

/** The pose with left and right swapped (diagnostic negative of the benchmark). */
export function mirrorAngles(a: Angles): Angles {
  const out: Angles = {};
  for (const [key, value] of Object.entries(a) as [AngleKey, number][]) {
    if (key === "torsoLean") out.torsoLean = -value + 0;
    else if (key.startsWith("left")) out[key.replace("left", "right") as AngleKey] = value;
    else out[key.replace("right", "left") as AngleKey] = value;
  }
  return out;
}
