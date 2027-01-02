import {
  ACESFilmicToneMapping,
  BufferAttribute,
  DirectionalLight,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  VSMShadowMap,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { createSource, type AudioSource } from "@/lib/audio/sources";
import { claimSharedElement, unlockAudio } from "@/lib/audio/unlock";
import { Figure } from "@/lib/coach3d/figure";
import { prepareBody } from "@/lib/coach3d/sharedBody";
import type { Song } from "@/lib/types";
import { chromeMaterial, chromeUniforms } from "./chrome";
import type { MotionSample } from "@/lib/coach3d/motion";
import { blend, Dance, type Rating } from "./dance";
import { Ribbon, type RibbonShape } from "./ribbon";
import { loadChoreo, SONGS, type PrototypeSong } from "./songs";
import { letterField, Title } from "./title";

type Mode = "home" | "practice" | "dance" | "result";

const query = new URLSearchParams(location.search);
const LOW = query.has("low");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const number = new Intl.NumberFormat("de-DE");

// ---------- Scene ----------
const canvas = $<HTMLCanvasElement>("stage");
const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !LOW;
// PCF turns the whole floor dark in Safari (seen in the iOS 27 simulator).
renderer.shadowMap.type = VSMShadowMap;
// The dancer sinks into the floor for the result: nothing of them may show below it.
renderer.clippingPlanes = [new Plane(new Vector3(0, 1, 0), 0.02)];
const scene = new Scene();
const camera = new PerspectiveCamera(28, 1, 0.1, 60);
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
const key = new DirectionalLight(0xffffff, 2.3);
key.position.set(-2.5, 5, 3.4);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.radius = 6;
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.02;
Object.assign(key.shadow.camera, {
  left: -3.4,
  right: 3.4,
  top: 3.4,
  bottom: -3.4,
  near: 0.1,
  far: 14,
});
scene.add(key, key.target);
const floor = new Mesh(
  new PlaneGeometry(30, 30).rotateX(-Math.PI / 2),
  new ShadowMaterial({ opacity: 0.26 }),
);
floor.receiveShadow = true;
scene.add(floor);

const ribbon = new Ribbon(LOW ? 300 : 620);
const titles = [new Title(0.2), new Title(0.42)] as const;
scene.add(ribbon.mesh, titles[0].mesh, titles[1].mesh);

const puddleShape = new LatheGeometry(
  // Rings on the surface and a round rim.
  Array.from({ length: 61 }, (_, i) => {
    const r = i / 60;
    const rim = Math.sqrt(Math.max(0, 1 - r ** 6));
    return new Vector2(r, (0.035 + 0.011 * Math.cos(r * 19) * (1 - r * 0.5)) * rim);
  }).reverse(),
  96,
);
puddleShape.setAttribute(
  "tint",
  new BufferAttribute(new Float32Array(puddleShape.attributes["position"]!.count * 4).fill(1), 4),
);
const puddle = new Mesh(puddleShape, chromeMaterial());
puddle.castShadow = true;
scene.add(puddle);

const DROPS = 26;
const dropShape = new SphereGeometry(1, 20, 14);
dropShape.setAttribute(
  "tint",
  new InstancedBufferAttribute(new Float32Array(DROPS * 4).fill(1), 4),
);
const drops = new InstancedMesh(dropShape, chromeMaterial(), DROPS);
drops.frustumCulled = false;
scene.add(drops);

// The figure and the lettering need their files before anything can be shown.
await Promise.all([
  prepareBody(),
  document.fonts.load("100px Modak"),
  document.fonts.load("800 30px Figtree"),
]);
const figure = new Figure({ accent: SONGS[0]!.accent, secondary: SONGS[0]!.second });
scene.add(figure.group);

// ---------- State ----------
let mode: Mode = "home";
let index = 0;
let song: PrototypeSong = SONGS[0]!;
let dance: Dance;
let source: AudioSource | null = null;
/** Changes with every start or stop, so a late answer of an old start is ignored. */
let ticket = 0;
let homeMs = 0;
let seconds = 0;
let sinceTitle = 0;
let handled = 0;
let score = 0;
let yaw = 0;
let pitch = 0.1;
let spin = 0;
let dragging = false;
let slow = false;
let grow = 1;
/** 1 once the camera may circle the sculpture. */
let orbit = 0;
/** Last pose and band on screen; a change of scene starts from them. */
let shown: MotionSample | null = null;
let band: { dance: Dance; shape: RibbonShape } | null = null;
/** Running change: the figure glides out of `pose`, the old band draws in, then `then` runs. */
let change: {
  pose: MotionSample | null;
  band: { dance: Dance; shape: RibbonShape } | null;
  age: number;
  then: (() => void) | null;
} | null = null;
const GLIDE_S = 0.45;
const DRAW_IN_S = 0.28;
/** Time set by a test instead of the music. */
let manualMs: number | null = null;
const weight = { home: 1, dance: 0, sculpture: 0, ahead: 0, sink: 0 };
const dances = new Map<string, Promise<Dance>>();

function danceOf(s: PrototypeSong): Promise<Dance> {
  let d = dances.get(s.id);
  if (!d) {
    d = loadChoreo(s.id).then((c) => {
      const probe = new Figure({ accent: s.accent, secondary: s.second });
      const made = new Dance(c, s, probe);
      probe.dispose();
      return made;
    });
    dances.set(s.id, d);
  }
  return d;
}

const fields = new Map<string, ReturnType<typeof letterField>>();
function field(text: string, seed: number) {
  let f = fields.get(text);
  if (!f) fields.set(text, (f = letterField(text, seed)));
  return f;
}

async function choose(i: number) {
  index = (i + SONGS.length) % SONGS.length;
  const next = SONGS[index]!;
  $("title").textContent = next.title;
  const ready = await danceOf(next);
  if (SONGS[index] !== next) return;
  leave(() => {
    ready.forget();
    ribbon.setBand(next.band, next.accent);
  });
  song = next;
  dance = ready;
  homeMs = 0;
  document.body.style.setProperty("--page", song.page);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", song.page);
  figure.setColors({ accent: song.accent, secondary: song.second });
  chromeUniforms.uA.value.set(song.accent);
  chromeUniforms.uB.value.set(song.second);
  titles.forEach((t, k) => t.show(field(song.lines[k]!, index * 2 + k)));
  sinceTitle = 0;
}

/** Starts a change of scene from what is on screen now. */
function leave(then: () => void) {
  change?.then?.();
  change = { pose: shown, band, age: 0, then };
  grow = 0;
}

function setMode(next: Mode, then: () => void = () => {}) {
  // Only the end of a dance flows on: there the band itself turns into the sculpture.
  if (next !== mode && next !== "result") {
    leave(then);
    Object.assign(weight, { home: 0, dance: 0, sculpture: 0, ahead: 0 });
    weight[next === "practice" ? "ahead" : next] = 1;
  }
  mode = next;
  document.body.dataset["mode"] = next;
  if (next === "home") sinceTitle = 0;
  if (next === "result") {
    yaw = 0;
    spin = 0;
  }
}

function stopMusic() {
  ticket++;
  source?.destroy();
  source = null;
}

async function start(next: "practice" | "dance") {
  stopMusic();
  // Inside the tap: iOS only lets this element play later if it was started here.
  unlockAudio();
  const mine = ticket;
  $("title").textContent = song.title;
  const url = new URL(`/demo-audio/${song.file}`, location.href).href;
  const own = createSource({ source: { type: "url", url } } as Song, {
    // Own origin, so the element with the volume control for iOS is safe here.
    element: claimSharedElement("local"),
  });
  source = own;
  try {
    await own.load();
    if (mine !== ticket) return;
    if (next === "practice" && slow) own.setRate?.(0.5);
    own.setVolume(1);
    own.seek(song.startMs);
    await own.play();
    if (mine !== ticket) return;
    handled = 0;
    score = 0;
    $("score").textContent = "0";
    const shaky = document.querySelector<HTMLInputElement>('input[value="shaky"]')!.checked;
    const now = dance;
    // The old band is still on screen for a moment and must keep its shape until it is gone.
    setMode(next, () => (next === "dance" ? now.simulate(shaky ? "shaky" : "good") : now.forget()));
  } catch {
    if (mine !== ticket) return;
    stopMusic();
    setMode("home");
    $("title").textContent = "Die Musik startet nicht. Tippe noch einmal.";
  }
}

const NAMES: Record<Rating, string> = { PERFECT: "Perfect", SUPER: "Super", X: "Daneben" };
function judge(timeMs: number) {
  while (handled < dance.hits.length && dance.hits[handled]!.timeMs <= timeMs) {
    const { rating } = dance.hits[handled++]!;
    score += rating === "PERFECT" ? 1000 : rating === "SUPER" ? 600 : 0;
    $("score").textContent = number.format(score);
    const el = $("rating");
    el.textContent = NAMES[rating];
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      calm
        ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [
            { opacity: 0, transform: "scale(0.5) rotate(-7deg)" },
            { opacity: 1, transform: "scale(1.12) rotate(-4deg)", offset: 0.16 },
            { opacity: 1, transform: "scale(1) rotate(-4deg)", offset: 0.7 },
            { opacity: 0, transform: "scale(1.04) translateY(-14px) rotate(-4deg)" },
          ],
      { duration: 850, easing: "ease-out" },
    );
    if (rating === "PERFECT") figure.cheer();
  }
}

// ---------- Framing ----------
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
const view: View & { left: number; right: number; top: number; bottom: number } = {
  x: 0,
  y: 1.1,
  w: 3,
  h: 2.5,
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};
let settled = false;
let wide = 1;

/** Keeps the scene in the part of the screen that the buttons leave free. */
function frame(dt: number, width: number, height: number, swing: number) {
  const across = width > height;
  const short = height <= 480;
  const panel = across ? (short ? 322 : 380) : 0;
  const free = {
    home: across ? [0, panel, 58, 0] : [0, 0, 78, 232],
    practice: across ? [0, panel, 30, 0] : [0, 0, 84, 176],
    dance: [0, 0, across ? 16 : 120, across ? 10 : 54],
    result: across ? [0, panel, 60, 10] : [0, 0, 78, 330],
  }[mode] as [number, number, number, number];
  const freeW = width - free[0] - free[1];
  const freeH = height - free[2] - free[3];
  const isWide = freeW / freeH > 1.05;
  const box: View = {
    home: isWide ? { x: 0, y: 1.14, w: 3.9, h: 2.6 } : { x: 0, y: 1.2, w: 1.95, h: 2.8 },
    practice: { x: 0, y: 1.05, w: 2, h: 2.4 },
    dance: isWide ? { x: -0.85, y: 1.12, w: 3.9, h: 2.5 } : { x: 0, y: 1.14, w: 2, h: 2.6 },
    result: { x: 0, y: 1.25, w: 2.3, h: 2.75 },
  }[mode];
  const k = settled ? 1 - Math.exp(-dt * 3.2) : 1;
  settled = true;
  const target = { ...box, left: free[0], right: free[1], top: free[2], bottom: free[3] };
  for (const name of Object.keys(target) as (keyof typeof target)[])
    view[name] += (target[name] - view[name]) * k;
  wide += ((isWide ? 1 : 0) - wide) * k;

  const half = Math.tan((camera.fov * Math.PI) / 360);
  const w = Math.max(1, width - view.left - view.right);
  const h = Math.max(1, height - view.top - view.bottom);
  const dist = Math.max((view.h / 2 / half) * (height / h), (view.w / 2 / half) * (height / w));
  const s = orbit;
  const turn = yaw * s + swing;
  const tilt = 0.03 + (pitch - 0.03) * s;
  camera.aspect = width / height;
  camera.position.set(
    view.x + Math.sin(turn) * Math.cos(tilt) * dist,
    view.y + Math.sin(tilt) * dist,
    Math.cos(turn) * Math.cos(tilt) * dist,
  );
  camera.lookAt(view.x, view.y, 0);
  camera.setViewOffset(
    width,
    height,
    (view.right - view.left) / 2,
    (view.bottom - view.top) / 2,
    width,
    height,
  );
  camera.updateMatrixWorld();

  const place = (t: Title, a: number[], b: number[]) => {
    const v = a.map((x, i) => x + (b[i]! - x) * wide);
    t.mesh.position.set(v[0]!, v[1]!, v[2]!);
    t.mesh.scale.setScalar(v[3]!);
    t.mesh.rotation.set(0, -v[4]! * 1.5, v[4]!);
  };
  place(titles[0], [0, 2.36, -0.5, 2.05, 0.05], [0, 1.86, -0.6, 3.95, 0.04]);
  place(titles[1], [0, 0.42, 0.6, 1.72, -0.05], [0, 0.44, 0.6, 2.9, -0.04]);
}

// ---------- Liquid details ----------
const point = new Vector3();
const ray = new Vector3();
const local = new Matrix4();
const noise = (n: number) => {
  const v = Math.sin(n * 91.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Drops leave the band, fly to the lettering and melt into it. */
function pourTitle() {
  titles.forEach((t, line) => {
    t.mesh.updateMatrixWorld();
    local.copy(t.mesh.matrixWorld).invert();
    const eye = ray.copy(camera.position).applyMatrix4(local);
    const [ex, ey, ez] = [eye.x, eye.y, eye.z];
    t.blobs.forEach((b, i) => {
      const k = clamp01((sinceTitle - 0.08 * i) / 0.95);
      if (mode !== "home" || k >= 1 || k <= 0 || calm) return b.set(0, 0, -1);
      ribbon.point(0.12 + i * 0.1, (i + line) % 2, point).applyMatrix4(local);
      const q = ez / (ez - point.z);
      const fx = ex + (point.x - ex) * q + 0.5;
      const fy = ey + (point.y - ey) * q + 0.208;
      const go = ease(k);
      const tx = 0.14 + (0.72 * i) / (t.blobs.length - 1);
      return b.set(
        fx + (tx - fx) * go,
        fy + (0.22 - fy) * go + Math.sin(k * Math.PI) * 0.05,
        0.034 * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.06)) ** 0.6,
      );
    });
  });
}

/** Splash of a hit. Like the band, it depends only on the song time. */
function splash(timeMs: number) {
  const hit = mode === "dance" ? dance.hits[handled - 1] : undefined;
  const age = hit ? (timeMs - hit.timeMs) / 1000 : 9;
  drops.visible = !!hit && hit.rating !== "X" && age < 1.1;
  if (!hit || !drops.visible) return;
  for (let i = 0; i < DROPS; i++) {
    dance.read(hit.timeMs, (i % 2) * 6, point);
    const a = noise(i + handled * 31) * Math.PI * 2;
    const speed = 0.5 + noise(i * 3 + handled) * 1.5;
    const size = (0.012 + noise(i * 7 + handled) ** 2 * 0.045) * (1 - ease(clamp01(age / 1.1)));
    const many = hit.rating === "PERFECT" || i < DROPS / 2;
    local
      .makeScale(size, size, size)
      .setPosition(
        point.x + Math.cos(a) * speed * age,
        point.y + (Math.sin(a) * speed + 0.9) * age - 2.6 * age * age,
        point.z + (noise(i * 5) - 0.3) * age,
      );
    if (!many) local.makeScale(0, 0, 0);
    drops.setMatrixAt(i, local);
  }
  drops.instanceMatrix.needsUpdate = true;
}

// ---------- Loop ----------
let lastShape = "";
function shapeAt(timeMs: number): RibbonShape {
  const s = weight.sculpture;
  const spans = { home: 7, practice: 1.1, dance: 8.5, result: 25 };
  return {
    timeMs,
    span:
      weight.home * spans.home +
      weight.dance * spans.dance +
      s * spans.result +
      weight.ahead * spans.practice,
    home: weight.home,
    dance: weight.dance,
    sculpture: s,
    ahead: weight.ahead,
    loop: mode === "home" || mode === "practice",
    aspect: wide,
    width: weight.ahead > 0.5 ? 0.1 : 1,
    grow: ease(grow),
  };
}

function step(dt: number) {
  seconds += dt;
  sinceTitle += dt;
  // Each mode is one corner; the weights slide there and always add up to 1.
  const goal = { home: 0, dance: 0, sculpture: 0, ahead: 0 };
  goal[mode === "result" ? "sculpture" : mode === "practice" ? "ahead" : mode] = 1;
  const k = 1 - Math.exp(-dt * (mode === "result" ? 2.4 : 4));
  for (const name of Object.keys(goal) as (keyof typeof goal)[]) {
    weight[name] += (goal[name] - weight[name]) * k;
    if (Math.abs(goal[name] - weight[name]) < 0.002) weight[name] = goal[name];
  }
  weight.sink = clamp01(weight.sink + (mode === "result" ? dt / 1.3 : -dt / 0.9));

  if (!change?.band || change.age >= DRAW_IN_S) grow = Math.min(1, grow + dt / 0.6);

  let timeMs: number;
  if (mode === "home") {
    homeMs += dt * 1000;
    timeMs = dance.wrap(dance.start + homeMs);
  } else if (mode === "result") timeMs = dance.end;
  else timeMs = manualMs ?? source?.getTimeMs() ?? dance.start;
  if (mode === "practice" && timeMs >= dance.end) {
    source?.seek(dance.start);
    timeMs = dance.start;
  }
  if (mode === "dance") {
    judge(timeMs);
    if (timeMs >= dance.end) finish();
  }
  timeMs = Math.min(dance.end, Math.max(dance.start, timeMs));

  if (mode === "dance" && dance.end - timeMs < 800)
    source?.setVolume(Math.max(0, (dance.end - timeMs) / 800));
  orbit += ((mode === "result" ? 1 : 0) - orbit) * (1 - Math.exp(-dt * 3));

  const sunk = ease(weight.sink);
  const pose = dance.at(timeMs);
  if (change) change.age += dt;
  shown =
    change?.pose && change.age < GLIDE_S
      ? blend(change.pose, pose, ease(change.age / GLIDE_S))
      : pose;
  figure.update(shown, seconds * 1000);
  figure.group.position.y = -2.3 * sunk;
  figure.group.visible = sunk < 0.999;
  puddle.scale.setScalar(Math.max(0.001, 0.72 * ease(clamp01(weight.sink * 2.4))));
  puddle.visible = weight.sink > 0;

  const shape = shapeAt(timeMs);
  const now = mode === "result" && weight.sculpture === 1 ? `${song.id}${score}` : "";
  const drawIn = change?.band && change.age < DRAW_IN_S ? change : null;
  if (drawIn) {
    const k = 1 - ease(drawIn.age / DRAW_IN_S);
    const old = drawIn.band!;
    ribbon.update(old.dance, { ...old.shape, grow: old.shape.grow * k });
  } else {
    change?.then?.();
    if (change) change.then = null;
    if (!now || now !== lastShape) ribbon.update(dance, shape);
    band = { dance, shape };
    if (change && change.age >= GLIDE_S) change = null;
  }
  lastShape = now;

  if (mode === "result" && !dragging && !calm) spin = Math.min(1, spin + dt);
  if (!dragging) yaw += dt * 0.28 * spin;
  const { clientWidth: width, clientHeight: height } = canvas;
  frame(dt, width, height, calm ? 0 : Math.sin(seconds * 0.45) * 0.05 * (1 - weight.sculpture));
  for (const t of titles) t.step(dt, calm ? 0 : seconds, mode === "home" ? 0 : 1);
  pourTitle();
  splash(timeMs);
  renderer.render(scene, camera);
}

function finish() {
  stopMusic();
  const best = dance.hits.length * 1000;
  const good = dance.hits.filter((h) => h.rating !== "X").length;
  $("summary").textContent =
    `${number.format(score)} von ${number.format(best)} Punkten, ` +
    `${good} von ${dance.hits.length} Moves getroffen (simuliert)`;
  setMode("result");
}

function resize() {
  const ratio = LOW ? 1 : Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  settled = false;
}

// ---------- Poster ----------
async function savePoster() {
  const W = 1080;
  const H = 1440;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const half = Math.tan((camera.fov * Math.PI) / 360);
  const dist = Math.max(1.75 / half, (1.3 / half) * (H / W));
  const cam = camera.clone();
  cam.clearViewOffset();
  cam.aspect = W / H;
  cam.position.set(
    Math.sin(yaw) * Math.cos(pitch) * dist,
    0.95 + Math.sin(pitch) * dist,
    Math.cos(yaw) * Math.cos(pitch) * dist,
  );
  cam.lookAt(0, 0.95, 0);
  cam.updateProjectionMatrix();
  renderer.render(scene, cam);
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const c = out.getContext("2d")!;
  c.fillStyle = song.page;
  c.fillRect(0, 0, W, H);
  c.drawImage(canvas, 0, 0);
  resize();
  c.fillStyle = "#26084f";
  let size = 130;
  c.font = `${size}px Modak`;
  size *= Math.min(1, (W - 140) / c.measureText(song.title).width);
  c.font = `${size}px Modak`;
  c.fillText(song.title, 70, H - 150);
  c.font = "800 34px Figtree";
  c.fillText(`${number.format(score)} Punkte`, 70, H - 84);
  c.textAlign = "right";
  c.fillText("DanceBeat", W - 70, H - 84);
  const blob = await new Promise<Blob | null>((done) => out.toBlob(done, "image/png"));
  if (!blob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dancebeat-${song.id}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

// ---------- Input ----------
function goHome() {
  stopMusic();
  homeMs = 0;
  const now = dance;
  $("title").textContent = song.title;
  setMode("home", () => now.forget());
}
$("prev").onclick = () => void choose(index - 1);
$("next").onclick = () => void choose(index + 1);
$("dance").onclick = $("toDance").onclick = $("again").onclick = () => void start("dance");
$("practice").onclick = () => void start("practice");
$("pause").onclick = $("home").onclick = goHome;
$("poster").onclick = () => void savePoster();
$("tempo").onclick = () => {
  slow = !slow;
  source?.setRate?.(slow ? 0.5 : 1);
  $("tempo").textContent = slow ? "Volles Tempo" : "Halbes Tempo";
};
let from = { x: 0, y: 0 };
canvas.onpointerdown = (e) => {
  from = { x: e.clientX, y: e.clientY };
  if (mode === "result") {
    dragging = true;
    spin = 0;
    canvas.setPointerCapture(e.pointerId);
  }
};
canvas.onpointermove = (e) => {
  if (!dragging) return;
  yaw -= (e.clientX - from.x) * 0.008;
  pitch = Math.min(1.1, Math.max(0.02, pitch + (e.clientY - from.y) * 0.005));
  from = { x: e.clientX, y: e.clientY };
};
canvas.onpointerup = canvas.onpointercancel = (e) => {
  const dx = e.clientX - from.x;
  if (mode === "home" && Math.abs(dx) > 50) void choose(index - Math.sign(dx));
  dragging = false;
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && (mode === "dance" || mode === "practice")) goHome();
});

// ---------- Start ----------
await choose(
  Math.max(
    0,
    SONGS.findIndex((s) => s.id === query.get("song")),
  ),
);
resize();
addEventListener("resize", resize);
setMode("home");

const gaps: number[] = [];
const work: number[] = [];
let last = performance.now();
let running = true;
function tick(now: number) {
  if (!running) return;
  const gap = now - last;
  last = now;
  const t0 = performance.now();
  step(Math.min(0.1, gap / 1000));
  gaps.push(gap);
  work.push(performance.now() - t0);
  if (gaps.length > 120) {
    gaps.shift();
    work.shift();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

if (query.has("stats")) {
  $("stats").hidden = false;
  setInterval(() => {
    const at = (list: number[], q: number) =>
      ([...list].sort((a, b) => a - b)[Math.floor(list.length * q)] ?? 0).toFixed(1);
    $("stats").textContent =
      `${(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)).toFixed(0)} Bilder/s\n` +
      `Abstand ${at(gaps, 0.5)} / ${at(gaps, 0.95)} ms\nRechenzeit ${at(work, 0.5)} / ${at(work, 0.95)} ms`;
  }, 500);
}

// Remote control for contact sheets and measurements (see check.ts).
if (import.meta.env.DEV)
  Object.assign(window, {
    proto: {
      hold: () => (running = false),
      step,
      choose,
      mode: (m: Mode, player: "good" | "shaky" = "good") => {
        stopMusic();
        handled = 0;
        score = 0;
        const now = dance;
        setMode(m, () => (m === "dance" ? now.simulate(player) : now.forget()));
      },
      time: (ms: number | null) => (manualMs = ms === null ? null : dance.start + ms),
      /** Milliseconds per frame including the GPU. */
      cost: (frames: number) => {
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        const t0 = performance.now();
        for (let i = 0; i < frames; i++) {
          step(1 / 60);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        }
        return (performance.now() - t0) / frames;
      },
    },
  });
