// Contact sheet of the 3D coach: poses of a demo song from several sides (scripts/coach/sheet.ts).
import { CoachStage, prepareBody } from "../../../src/lib/coach3d/stage.ts";
import { MotionTrack, REST_BONES, type FullPose } from "../../../src/lib/coach3d/motion.ts";
import type { Choreography } from "../../../src/lib/types.ts";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

const q = new URLSearchParams(location.search);
const demo = q.get("demo") ?? "gold-in-my-pocket";
const times = (q.get("t") ?? "").split(",").filter(Boolean).map(Number);
const yaws = (q.get("yaw") ?? "0,90,180").split(",").map(Number);
const [w, h] = (q.get("size") ?? "200x300").split("x").map(Number) as [number, number];
const files = import.meta.glob("../../../src/data/demos/*.choreo.json", { import: "default" });
const data = (await files[`../../../src/data/demos/${demo}.choreo.json`]!()) as
  Choreography | { choreo: Choreography };
const choreo = "choreo" in data ? data.choreo : data;
const canvas = document.createElement("canvas");
const t0 = performance.now();
await prepareBody();
const stage = new CoachStage(canvas, {
  colors: { accent: q.get("accent") ?? choreo.accentColor, secondary: choreo.secondaryColor },
  floor: q.has("floor"),
  maxPixelRatio: 2,
});
const build = performance.now() - t0;
stage.resize(w, h);
const track = new MotionTrack(choreo.frames, q.get("side") === "back" ? "back" : "front");
const moves = times.length
  ? times
  : Array.from(
      { length: 8 },
      (_, i) => choreo.moves[Math.floor(((i + 1) * choreo.moves.length) / 9)]!.timeMs,
    );
// `look=height,distance`: a close-up of the figure at that height.
const look = q.get("look")?.split(",").map(Number) as [number, number] | undefined;
const parts = stage as unknown as {
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  scene: Scene;
};
const closeUp = ([height, distance]: [number, number], yaw: number) => {
  const x = stage.figure.joints!.head[0];
  const z = stage.figure.joints!.head[2];
  parts.camera.position.set(x + Math.sin(yaw) * distance, height, z + Math.cos(yaw) * distance);
  parts.camera.lookAt(x, height, z);
  parts.renderer.render(parts.scene, parts.camera);
};
// `pose=up,squat,cross`: extreme poses instead of moments of the song.
type Bones = Partial<FullPose["bones"]>;
const EXTREMES: Record<string, { bones: Bones; height: number }> = {
  up: {
    bones: {
      leftUpperArm: [0.3, 0.95, 0],
      leftForearm: [0.05, 1, 0.05],
      rightUpperArm: [-0.3, 0.95, 0],
      rightForearm: [-0.05, 1, 0.05],
    },
    height: 0.86,
  },
  squat: {
    bones: {
      torso: [0, 0.85, 0.5],
      leftThigh: [0.45, -0.2, 0.87],
      leftShin: [0, -0.8, -0.6],
      rightThigh: [-0.45, -0.2, 0.87],
      rightShin: [0, -0.8, -0.6],
      leftUpperArm: [0.3, -0.5, 0.8],
      leftForearm: [0, 0, 1],
      rightUpperArm: [-0.3, -0.5, 0.8],
      rightForearm: [0, 0, 1],
    },
    height: 0.48,
  },
  cross: {
    bones: {
      leftUpperArm: [0.15, -0.8, 0.58],
      leftForearm: [-0.93, 0.2, 0.3],
      rightUpperArm: [-0.15, -0.72, 0.68],
      rightForearm: [0.93, 0.28, 0.22],
    },
    height: 0.86,
  },
};
const poses = (q.get("pose") ?? "").split(",").filter(Boolean);
const samples = poses.length
  ? poses.map((name) => ({
      pose: { yawDeg: 0, bones: { ...REST_BONES, ...EXTREMES[name]!.bones } },
      pelvis: [0, EXTREMES[name]!.height, 0] as [number, number, number],
    }))
  : moves.map((t) => track.at(t));
// `play=startMs`: the song runs on in real time, a picture every 200 ms (for hair and swing).
const playFrom = q.get("play") ? Number(q.get("play")) : null;
const sheet = document.querySelector<HTMLCanvasElement>("#sheet")!;
const dpr = canvas.width / w;
// `blink=0..1`: how far the lids are closed in the stills (default open).
const blink = Number(q.get("blink") ?? 0);
// `cheer=0..1`: how much the figure beams in the stills.
const cheer = Number(q.get("cheer") ?? 0);
sheet.width = (playFrom === null ? samples.length : 10) * canvas.width;
sheet.height = yaws.length * canvas.height;
sheet.style.width = `${sheet.width / dpr}px`;
const ctx = sheet.getContext("2d")!;
for (const [r, yaw] of yaws.entries())
  for (const [c, sample] of samples.entries()) {
    stage.orbit((yaw * Math.PI) / 180);
    for (let k = 0; k < 60; k++) stage.render(sample);
    stage.figure.setBlink(blink);
    stage.figure.setCheer(cheer);
    parts.renderer.render(parts.scene, parts.camera);
    if (look) closeUp(look, (yaw * Math.PI) / 180);
    ctx.drawImage(canvas, c * canvas.width, r * canvas.height);
  }
if (playFrom !== null) {
  stage.orbit(0);
  ctx.clearRect(0, 0, sheet.width, sheet.height);
  const t1 = performance.now();
  for (let shot = 0; shot < 10;) {
    await new Promise((r) => requestAnimationFrame(r));
    const passed = performance.now() - t1;
    stage.render(track.at(playFrom + passed));
    if (passed < 1000 + shot * 200) continue;
    if (look) closeUp(look, 0);
    ctx.drawImage(canvas, shot++ * canvas.width, 0);
  }
}
document.title = `ready figure=${stage.figure.kind} build=${build.toFixed(0)}ms triangles=${stage.info.triangles}`;
