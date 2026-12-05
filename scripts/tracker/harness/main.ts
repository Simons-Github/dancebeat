// Browser side of the tracker bench: runs the app's own video analysis (same estimator, models and
// WASM runtime as the game) over each job's video file and posts the raw track back to run.ts.
import { createMediaPipeEstimator } from "../../../src/lib/mediapipePoseEstimator.ts";
import type { PoseEstimator } from "../../../src/lib/poseEstimator.ts";
import { analyzeVideo } from "../../../src/lib/videoAnalysis.ts";
import type { Job, JobResult } from "../jobs.ts";

const log = (line: string) => {
  document.getElementById("log")!.textContent += `${line}\n`;
};
const post = (path: string, body: unknown) =>
  fetch(path, { method: "POST", body: JSON.stringify(body) });

function renderer(): string {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "unknown";
}

async function loadVideo(index: number): Promise<HTMLVideoElement> {
  // As a blob, so that every seek is served from memory.
  const blob = await (await fetch(`/bench/video/${index}`)).blob();
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.style.width = "320px";
  // In the document and visible: otherwise no video-frame callbacks fire.
  document.body.prepend(video);
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error(video.error?.message || "video not playable"));
    video.src = URL.createObjectURL(blob);
  });
  return video;
}

async function run(job: Job, index: number): Promise<JobResult> {
  const video = await loadVideo(index);
  const base = createMediaPipeEstimator(job.model, job.delegate, job.numPoses);
  const detectMs: number[] = [];
  const timed: PoseEstimator = {
    ...base,
    detectAllWorld(v, ts) {
      const start = performance.now();
      const found = base.detectAllWorld!(v, ts);
      detectMs.push(performance.now() - start);
      return found;
    },
  };
  try {
    const { delegate } = await timed.init();
    const track = await analyzeVideo(video, timed, { intervalMs: job.intervalMs });
    return { name: job.name, delegate, renderer: renderer(), detectMs, track };
  } finally {
    base.close();
    URL.revokeObjectURL(video.src);
    video.remove();
  }
}

async function main() {
  const jobs = (await (await fetch("/bench/jobs")).json()) as Job[];
  for (const [index, job] of jobs.entries()) {
    try {
      const result = await run(job, index);
      await post("/bench/result", result);
      log(`${index + 1}/${jobs.length} ${job.name}`);
    } catch (e) {
      await post("/bench/error", { name: job.name, message: String(e) });
    }
  }
  await post("/bench/done", {});
}

void main();
