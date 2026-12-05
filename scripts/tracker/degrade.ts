// Names of the tracker runs and the artificial degradations. Pure logic.
import type { PoseModel } from "../../src/lib/mediapipe.ts";

export interface Degradation {
  /** ffmpeg video filter. */
  filter: string;
  /** Visible part of the original image as fractions: top-left corner and size. */
  window: { x: number; y: number; width: number; height: number };
}
const whole = { x: 0, y: 0, width: 1, height: 1 };

export const DEGRADATIONS: Record<string, Degradation> = {
  /** Dim room: much darker, with sensor noise. */
  dark: { filter: "eq=brightness=-0.25:contrast=0.6,noise=alls=12:allf=t", window: whole },
  /** Weak camera: 426x240. */
  small: { filter: "scale=426:240", window: whole },
  /** Standing too close or badly framed: portrait cut around the middle of the stage. */
  portrait: {
    filter: "crop=608:1080:656:0",
    window: { x: 656 / 1920, y: 0, width: 608 / 1920, height: 1 },
  },
};

export const runName = (clip: string, view: string, model: PoseModel) =>
  `${clip.replace("_cAll_", `_${view}_`)}.${model}`;
export const degradedName = (clip: string, kind: string) =>
  `${runName(clip, "c01", "lite")}.${kind}`;

/** A player who stands still: the first picture of the video, held, with fresh sensor noise. */
export const STILL_FILTER = "trim=end_frame=1,loop=loop=-1:size=1,noise=alls=8:allf=t";
export const stillName = (clip: string) => `${runName(clip, "c01", "lite")}.still`;
