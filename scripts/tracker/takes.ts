// The takes of one condition (view, model, degradation) of one split.
import { CLIPS, VIDEO_FPS, type BenchClip, type View } from "./data.ts";
import { degradedName, runName } from "./degrade.ts";
import type { PoseModel } from "../../src/lib/mediapipe.ts";
import {
  CHOREOS,
  bpmOf,
  choreoOf,
  otherDancer,
  readRun,
  trackerSeries,
  truthFor,
  windowOf,
} from "./runs.ts";
import type { Take } from "./summary.ts";

export interface Condition {
  view: View;
  model: PoseModel;
  degradation: string | null;
}

export function loadTakes(
  split: BenchClip["split"],
  { view, model, degradation }: Condition,
  only?: (clip: string) => boolean,
): Take[] {
  return CLIPS.filter((c) => c.split === split && (only?.(c.clip) ?? true)).flatMap((c) => {
    const name = degradation ? degradedName(c.clip, degradation) : runName(c.clip, view, model);
    const run = c.views.includes(view) ? readRun(name) : null;
    if (!run) return [];
    const window = windowOf(degradation);
    const truth = (clip: string) => truthFor(clip, view, c.clip, window).series;
    return [
      {
        clip: c.clip,
        genre: c.genre,
        bpm: bpmOf(c.clip),
        fps: VIDEO_FPS,
        choreo: choreoOf(c.clip),
        player: trackerSeries(run),
        own: truth(c.clip),
        others: Object.fromEntries(CHOREOS.map((ch) => [ch, truth(otherDancer(c, ch))])),
      },
    ];
  });
}
