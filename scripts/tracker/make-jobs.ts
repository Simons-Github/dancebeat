// Writes the job lists of the tracker bench (run: `bun scripts/tracker/make-jobs.ts`):
// jobs-main.json (live model on every video, "full" on the front views, CPU timing),
// jobs-degraded.json (front views of the test clips made worse with ffmpeg) and
// jobs-still.json (a player who stands still, one per clip).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { CLIPS, base, dataDir, videoName, videoPath } from "./data.ts";
import { DEGRADATIONS, STILL_FILTER, degradedName, runName, stillName } from "./degrade.ts";
import type { Job } from "./jobs.ts";

/** The camera of a phone: about 30 frames per second of the 59.94 fps video. */
const intervalMs = 2002 / 60;
const job = (name: string, video: string, model: Job["model"], delegate: Job["delegate"]): Job => ({
  name,
  video,
  model,
  delegate,
  intervalMs,
  numPoses: 1,
});

const main: Job[] = [];
for (const { clip, views } of CLIPS)
  for (const view of views) {
    main.push(job(runName(clip, view, "lite"), videoPath(clip, view), "lite", "GPU"));
    if (view !== "c01") continue;
    main.push(job(runName(clip, view, "full"), videoPath(clip, view), "full", "GPU"));
  }
// CPU timing on one clip per genre; the angles are those of the GPU runs up to rounding.
for (const { clip, split, views } of CLIPS.filter((c) => c.split === "test"))
  if (views.length > 1)
    for (const model of ["lite", "full"] as const)
      main.push(job(`${runName(clip, "c01", model)}.cpu`, videoPath(clip, "c01"), model, "CPU"));

const degraded: Job[] = [];
mkdirSync(path.join(dataDir, "degraded"), { recursive: true });
for (const { clip, split } of CLIPS) {
  if (split !== "test") continue;
  for (const [kind, { filter }] of Object.entries(DEGRADATIONS)) {
    const name = degradedName(clip, kind);
    const file = path.join(dataDir, "degraded", `${name}.mp4`);
    if (!existsSync(file))
      execFileSync("ffmpeg", [
        ...["-v", "error", "-i", videoPath(clip, "c01"), "-vf", filter, "-an"],
        ...["-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-fps_mode", "passthrough"],
        file,
      ]);
    degraded.push(job(name, file, "lite", "GPU"));
  }
  console.log(videoName(clip, "c01"));
}
const still: Job[] = [];
for (const { clip } of CLIPS) {
  const name = stillName(clip);
  const file = path.join(dataDir, "degraded", `${name}.mp4`);
  if (!existsSync(file))
    execFileSync("ffmpeg", [
      ...["-v", "error", "-i", videoPath(clip, "c01"), "-vf", STILL_FILTER, "-an"],
      ...["-frames:v", "480", "-r", "60000/1001", "-c:v", "libx264", "-crf", "20"],
      ...["-pix_fmt", "yuv420p", file],
    ]);
  still.push(job(name, file, "lite", "GPU"));
}
writeFileSync(path.join(base, "jobs-still.json"), JSON.stringify(still, null, 1));
writeFileSync(path.join(base, "jobs-main.json"), JSON.stringify(main, null, 1));
writeFileSync(path.join(base, "jobs-degraded.json"), JSON.stringify(degraded, null, 1));
console.log(`${main.length} main jobs, ${degraded.length} degraded jobs`);
