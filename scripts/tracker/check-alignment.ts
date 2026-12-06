// Sanity check of the ground truth (run: `bun scripts/tracker/check-alignment.ts`): if camera,
// projection and frame timing are right, the tracker error is smallest at a frame offset of 0
// and the projected joints lie close to the tracked ones.
import { CLIPS, VIDEO_FPS } from "./data.ts";
import { runName } from "./degrade.ts";
import { JOINTS, addErrors, emptyErrors, quantile } from "./metrics.ts";
import { readRun, trackerSeries, truthFor } from "./runs.ts";

const takes = CLIPS.flatMap((c) => {
  const run = readRun(runName(c.clip, "c01", "lite"));
  return run ? [{ run, truth: truthFor(c.clip, "c01") }] : [];
});
console.log(`${takes.length} clips, front view, lite`);
for (const offset of [-6, -4, -2, -1, 0, 1, 2, 4, 6]) {
  const errors = emptyErrors();
  for (const { run, truth } of takes) {
    const player = trackerSeries(run).map((s) => ({
      ...s,
      timeMs: s.timeMs - (offset * 1000) / VIDEO_FPS,
    }));
    addErrors(errors, player, truth.series, VIDEO_FPS);
  }
  const all = JOINTS.flatMap((k) => errors[k]!.abs);
  console.log(`offset ${offset} frames: median angle error ${quantile(all, 0.5).toFixed(2)} deg`);
}
const LIMBS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const distances: number[] = [];
for (const { run, truth } of takes)
  for (const s of run.track.samples) {
    const found = s.poses[0];
    const expected = truth.frames[Math.round((s.timeMs * VIDEO_FPS) / 1000)];
    if (!found || !expected) continue;
    const px = (i: number, lm: typeof found) => [lm[i]![0] * 1920, lm[i]![1] * 1080] as const;
    const mid = (a: number, b: number) => [
      (px(a, expected)[0] + px(b, expected)[0]) / 2,
      (px(a, expected)[1] + px(b, expected)[1]) / 2,
    ];
    const [s0, h0] = [mid(11, 12), mid(23, 24)];
    const torso = Math.hypot(s0[0]! - h0[0]!, s0[1]! - h0[1]!);
    for (const i of LIMBS) {
      const [a, b] = [px(i, found), px(i, expected)];
      distances.push(Math.hypot(a[0] - b[0], a[1] - b[1]) / torso);
    }
  }
console.log(
  `joint distance in torso lengths: median ${quantile(distances, 0.5).toFixed(3)}, p90 ${quantile(distances, 0.9).toFixed(3)}`,
);
