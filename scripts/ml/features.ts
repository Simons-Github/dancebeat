/**
 * Feature export of the scoring model (Etappe 16b). All geometry stays here in TypeScript, with
 * the game's `computeAngles`; Python only reads the numbers. Pure logic.
 */
import { cameraView, turnWorld } from "../../src/lib/aist.ts";
import { randomFromString } from "../../src/lib/random.ts";
import { angleDeviation } from "../../src/lib/scoring.ts";
import type { PoseTrackFile } from "../../src/lib/poseTrackFile.ts";
import type { AngleKey, Angles } from "../../src/lib/types.ts";
import { anglesAt, beatMs, clipFromTrack, mirrorAngles, type Clip } from "./clips.ts";
import { WINDOW_SAMPLES, windowTimes, type WindowRef } from "./pairs.ts";

/** Order of the angle channels in every exported window. */
export const ANGLE_ORDER: readonly AngleKey[] = [
  "leftShoulder",
  "rightShoulder",
  "leftElbow",
  "rightElbow",
  "leftHip",
  "rightHip",
  "leftKnee",
  "rightKnee",
  "torsoLean",
];

/** Windows are int16 in hundredths of a degree. */
export const ANGLE_SCALE = 100;
export const MISSING_ANGLE = -32768;
export const WINDOW_VALUES = WINDOW_SAMPLES * ANGLE_ORDER.length;

/** Variant 0 is the clean clip; the others turn the camera and jitter the sample times. */
export const VARIANTS = 4;
/** Camera yaw of an augmented variant, uniform in ±this (chosen before training). */
export const YAW_RANGE_DEG = 30;
/** Sample time jitter of an augmented variant: a live frame arrives up to a camera frame late. */
export const TIME_JITTER_MS = 35;

/** Camera yaw of a clip in a variant, seeded by name. */
export function variantYaw(name: string, variant: number): number {
  if (variant === 0) return 0;
  return (randomFromString(`yaw:${name}:${variant}`)() * 2 - 1) * YAW_RANGE_DEG;
}

/** The clip seen by a camera turned by `yawDeg` (from the world landmarks of the track). */
export function turnedClip(file: PoseTrackFile, yawDeg: number): Clip {
  if (yawDeg === 0) return clipFromTrack(file);
  const samples = file.track.samples.map((s) =>
    s.world
      ? { ...s, landmarks: cameraView(turnWorld(s.world, yawDeg)).landmarks }
      : { ...s, landmarks: null },
  );
  return clipFromTrack({ ...file, track: { ...file.track, samples } });
}

/**
 * Angles of a window in `variant`. `clip` is the variant's clip (`turnedClip`); augmented
 * variants also move every sample by a seeded jitter.
 */
export function sampleWindow(clip: Clip, window: WindowRef, variant: number): Angles[] {
  const random = randomFromString(`time:${windowKey(window)}:${variant}`);
  // Offsets from the beat in song time, scaled to the clip's tempo.
  return windowTimes(0).map((offset) => {
    const jitter = variant === 0 ? 0 : (random() * 2 - 1) * TIME_JITTER_MS;
    const angles = anglesAt(
      clip,
      window.beat * beatMs(clip) + ((offset + jitter) * window.bpm) / clip.bpm,
    );
    return window.mirror ? mirrorAngles(angles) : angles;
  });
}

/**
 * The training window table [window, variant, sample, angle] of `windows`, clip by clip and
 * variant by variant, so only one turned clip is in memory.
 */
export function windowTable(
  tracks: readonly PoseTrackFile[],
  windows: readonly WindowRef[],
): Int16Array {
  const table = new Int16Array(windows.length * VARIANTS * WINDOW_VALUES);
  const byClip = new Map<string, number[]>();
  windows.forEach((w, i) => {
    const list = byClip.get(w.clip);
    if (list) list.push(i);
    else byClip.set(w.clip, [i]);
  });
  for (const track of tracks) {
    const name = clipFromTrack(track).name;
    const mine = byClip.get(name);
    if (!mine) continue;
    for (let v = 0; v < VARIANTS; v++) {
      const clip = turnedClip(track, variantYaw(name, v));
      for (const i of mine)
        encodeWindow(sampleWindow(clip, windows[i]!, v), table, (i * VARIANTS + v) * WINDOW_VALUES);
    }
  }
  return table;
}

/** Collects distinct windows and numbers them. */
export function windowIndex() {
  const windows: WindowRef[] = [];
  const ids = new Map<string, number>();
  const idOf = (w: WindowRef) => {
    const key = windowKey(w);
    let id = ids.get(key);
    if (id === undefined) {
      id = windows.push(w) - 1;
      ids.set(key, id);
    }
    return id;
  };
  return { windows, idOf };
}

/** Writes one window into `out` at `at` (WINDOW_VALUES values, sample by sample). */
export function encodeWindow(angles: readonly Angles[], out: Int16Array, at: number) {
  if (angles.length !== WINDOW_SAMPLES) throw new Error("Fenster mit falscher Länge");
  angles.forEach((a, i) => {
    ANGLE_ORDER.forEach((key, k) => {
      const v = a[key];
      out[at + i * ANGLE_ORDER.length + k] =
        v == null ? MISSING_ANGLE : Math.round(v * ANGLE_SCALE);
    });
  });
}

export const windowKey = (w: WindowRef) =>
  `${w.clip}|${w.beat}|${w.bpm}${w.mirror ? "|mirror" : ""}`;

/** A mirrored window is a negative only if it differs this much from the positive on average. */
export const MIRROR_MIN_DEG = 20;

/**
 * The mirrored negative of a positive window of `clip` (the clean variant), or null when the move
 * is too symmetric to tell the sides apart.
 */
export function mirrorNegative(clip: Clip, pos: WindowRef): WindowRef | null {
  const mirrored: WindowRef = { ...pos, mirror: true };
  const clean = sampleWindow(clip, pos, 0);
  const swapped = sampleWindow(clip, mirrored, 0);
  const deviations = clean.flatMap((a, i) => angleDeviation(swapped[i]!, a) ?? []);
  if (!deviations.length) return null;
  const mean = deviations.reduce((x, y) => x + y, 0) / deviations.length;
  return mean >= MIRROR_MIN_DEG ? mirrored : null;
}
