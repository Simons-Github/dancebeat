// Contact sheet of the 3D coach: poses of a demo song from several sides (scripts/coach/sheet.ts).
import { CoachStage } from "../../../src/lib/coach3d/stage.ts";
import { MotionTrack } from "../../../src/lib/coach3d/motion.ts";
import type { Choreography } from "../../../src/lib/types.ts";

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
const sheet = document.querySelector<HTMLCanvasElement>("#sheet")!;
const dpr = canvas.width / w;
sheet.width = moves.length * canvas.width;
sheet.height = yaws.length * canvas.height;
sheet.style.width = `${sheet.width / dpr}px`;
const ctx = sheet.getContext("2d")!;
for (const [r, yaw] of yaws.entries())
  for (const [c, t] of moves.entries()) {
    stage.orbit((yaw * Math.PI) / 180);
    for (let k = 0; k < 60; k++) stage.render(track.at(t));
    ctx.drawImage(canvas, c * canvas.width, r * canvas.height);
  }
document.title = `ready build=${build.toFixed(0)}ms triangles=${stage.info.triangles}`;
