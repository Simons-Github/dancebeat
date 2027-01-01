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

import { SCULPTURE } from "@/theme";
import { Figure } from "../coach3d/figure";
import type { MotionSample } from "../coach3d/motion";
import { blendSamples } from "./blend";
import { chromeMaterial, createChromeColors } from "./chrome";
import type { Dance } from "./dance";
import { POINT } from "./path";
import type { DanceQuality } from "./quality";
import {
  Ribbon,
  ribbonColors,
  type RibbonColors,
  type RibbonForm,
  type RibbonShape,
  type RibbonSource,
} from "./ribbon";
import type { DanceSection } from "./section";

export type StageMode = "dance" | "result";

/** Space in CSS pixels at each edge that buttons and text need; the picture stays clear of it. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface StageView {
  mode: StageMode;
  dance: Dance;
  quality: DanceQuality | null;
  /** The stretch of the dance in the sculpture (mode `result`). */
  section?: DanceSection | undefined;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FORM: Record<StageMode, RibbonForm> = { dance: "trail", result: "sculpture" };
/** What has to fit into the free part of the picture (metres). */
const BOXES: Record<StageMode, { tall: Box; wide: Box }> = {
  dance: { tall: { x: 0, y: 1.14, w: 1.85, h: 2.6 }, wide: { x: -0.85, y: 1.12, w: 3.9, h: 2.5 } },
  result: { tall: { x: 0, y: 1.25, w: 2.3, h: 2.75 }, wide: { x: 0, y: 1.25, w: 2.3, h: 2.75 } },
};
/** Free part wider than this share of its height: the trail runs off sideways. */
const WIDE_FROM = 1.05;
const PUDDLE_RADIUS = 0.72;
/** Height angle of the camera: at rest, and the limits when dragging. */
const TILT = { rest: 0.03, result: 0.1, min: 0.02, max: 1.1 };
const SPLASH_S = 1.1;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const noise = (n: number) => {
  const v = Math.sin(n * 91.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Flat drop of chrome on the floor: rings on the surface and a round rim. */
function puddleShape() {
  const g = new LatheGeometry(
    Array.from({ length: 61 }, (_, i) => {
      const r = i / 60;
      const rim = Math.sqrt(Math.max(0, 1 - r ** 6));
      return new Vector2(r, (0.035 + 0.011 * Math.cos(r * 19) * (1 - r * 0.5)) * rim);
    }).reverse(),
    96,
  );
  const n = g.attributes["position"]!.count;
  return g.setAttribute("tint", new BufferAttribute(new Float32Array(n * 4).fill(1), 4));
}

/**
 * The scene of "Skulptur + Chrom": coach, chrome band, sculpture. Draws only when `render` is
 * called. VSM shadows: PCF turns the whole floor dark in Safari.
 */
export class SculptureStage {
  readonly figure: Figure;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(SCULPTURE.fov, 1, 0.1, 60);
  private readonly chrome = createChromeColors();
  private readonly key: DirectionalLight;
  private readonly puddle: Mesh;
  private readonly drops: InstancedMesh;
  private readonly own: { dispose(): void }[] = [];
  private ribbon: Ribbon;
  private maxPixelRatio = 2;
  private simple = false;
  private width = 1;
  private height = 1;

  private view: StageView | null = null;
  private colors: RibbonColors = ribbonColors(["#ffffff"], "#ffffff");
  private seconds = 0;
  private grow = 0;
  private sink = 0;
  private orbit = 0;
  private yaw = 0;
  private pitch = TILT.result;
  private spin = 0;
  private wide = 0;
  private framed: (Box & Insets) | null = null;
  /** The band on screen: a change of scene draws it in first. */
  private band: { source: RibbonSource; shape: RibbonShape } | null = null;
  private leaving: { source: RibbonSource; shape: RibbonShape; age: number } | null = null;
  private shown: MotionSample | null = null;
  private glide: { pose: MotionSample; age: number } | null = null;
  private splash: { age: number; x: number[]; big: boolean; seed: number } | null = null;
  /** The finished sculpture stands still: its band is computed once. */
  private still = false;
  private readonly point = new Vector3();
  private readonly matrix = new Matrix4();

  /** Throws if the browser offers no WebGL 2. */
  constructor(readonly canvas: HTMLCanvasElement) {
    const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer = renderer;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = SCULPTURE.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = VSMShadowMap;
    // The dancer sinks into the floor for the result: nothing of them may show below it.
    renderer.clippingPlanes = [new Plane(new Vector3(0, 1, 0), 0.02)];
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = SCULPTURE.ambient;
    room.dispose();
    pmrem.dispose();
    this.own.push(env);

    const key = new DirectionalLight(0xffffff, SCULPTURE.key);
    this.key = key;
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
    this.own.push(key);
    const floorShape = new PlaneGeometry(30, 30).rotateX(-Math.PI / 2);
    const floorLook = new ShadowMaterial({ opacity: SCULPTURE.shadow });
    const floor = new Mesh(floorShape, floorLook);
    floor.receiveShadow = true;

    const shape = puddleShape();
    const metal = chromeMaterial(this.chrome);
    this.puddle = new Mesh(shape, metal);
    this.puddle.castShadow = true;
    this.puddle.visible = false;
    const drop = new SphereGeometry(1, 20, 14);
    drop.setAttribute(
      "tint",
      new InstancedBufferAttribute(new Float32Array(SCULPTURE.drops * 4).fill(1), 4),
    );
    this.drops = new InstancedMesh(drop, metal, SCULPTURE.drops);
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    this.ribbon = new Ribbon(SCULPTURE.rows, this.chrome);
    this.figure = new Figure({ accent: "#ffffff", secondary: "#ffffff" });
    this.scene.add(
      key,
      key.target,
      floor,
      this.puddle,
      this.drops,
      this.ribbon.mesh,
      this.figure.group,
    );
    this.own.push(floorShape, floorLook, shape, metal, drop, this.drops, this.figure);
  }

  /** What is shown from now on. The old band draws in, the new one grows out of the hands. */
  show(next: StageView) {
    const old = this.view;
    if (old?.mode === next.mode && old.dance === next.dance && old.quality === next.quality)
      return void (this.view = next);
    this.view = next;
    this.still = false;
    if (this.band) this.leaving = { ...this.band, age: 0 };
    this.band = null;
    this.grow = 0;
    if (this.shown) this.glide = { pose: this.shown, age: 0 };
    if (next.mode === "result") {
      this.yaw = 0;
      this.spin = 0;
      this.pitch = TILT.result;
      // Opened without the game before it: the sculpture is simply there.
      if (!old) this.sink = 1;
    } else this.sink = 0;
    const { scene } = next.dance;
    this.figure.setColors({ accent: scene.accent, secondary: scene.second });
    this.colors = ribbonColors(scene.band, scene.accent);
    this.chrome.uA.value.set(scene.accent);
    this.chrome.uB.value.set(scene.second);
  }

  resize(width: number, height: number, maxPixelRatio = this.maxPixelRatio) {
    if (width < 1 || height < 1) return;
    if (width !== this.width || height !== this.height) this.framed = null;
    this.width = width;
    this.height = height;
    this.maxPixelRatio = maxPixelRatio;
    const ratio = Math.min(window.devicePixelRatio || 1, this.simple ? 1 : maxPixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
  }

  /** Cheaper picture for slow devices: fewer pixels, no shadows, a coarser band. */
  simplify() {
    if (this.simple) return;
    this.simple = true;
    this.renderer.shadowMap.enabled = false;
    this.key.castShadow = false;
    this.scene.remove(this.ribbon.mesh);
    this.ribbon.dispose();
    this.ribbon = new Ribbon(SCULPTURE.lowRows, this.chrome);
    this.scene.add(this.ribbon.mesh);
    this.still = false;
    this.resize(this.width, this.height);
  }

  /** Turns the sculpture by dragging, in pixels. */
  drag(move: { x: number; y: number }) {
    this.spin = 0;
    this.yaw -= move.x * SCULPTURE.turnPerPx;
    this.pitch = Math.min(
      TILT.max,
      Math.max(TILT.min, this.pitch + move.y * SCULPTURE.turnPerPx * 0.6),
    );
  }

  /** Drops fly off the hands: a move was hit. Starts when the judgement arrives. */
  hit(timeMs: number, big: boolean) {
    if (!this.view) return;
    const x: number[] = [];
    for (const at of [POINT.leftHand, POINT.rightHand]) {
      this.view.dance.path.read(timeMs, at, this.point);
      x.push(this.point.x, this.point.y, this.point.z);
    }
    this.splash = { age: 0, x, big, seed: (this.splash?.seed ?? 0) + 1 };
  }

  /** `calm`: reduced motion, nothing moves on its own. */
  render(opts: { timeMs: number; dt: number; free: Insets; calm?: boolean; dragging?: boolean }) {
    const { view } = this;
    if (!view) return;
    const { dance, mode } = view;
    const { free, calm = false } = opts;
    const dt = Math.min(0.1, Math.max(0, opts.dt));
    const result = mode === "result";
    this.seconds += dt;
    this.sink = clamp01(this.sink + (result ? dt / (calm ? 0.01 : SCULPTURE.sink) : -dt / 0.9));
    this.orbit += ((result ? 1 : 0) - this.orbit) * (1 - Math.exp(-dt * 3));

    this.pose(result ? null : dance.track.at(opts.timeMs), dt);
    this.ribbonStep(view, opts.timeMs, dt, calm);
    this.splashStep(dt);

    if (result && !opts.dragging && !calm) this.spin = Math.min(1, this.spin + dt);
    if (!opts.dragging) this.yaw += dt * SCULPTURE.spin * this.spin;
    this.frame(mode, free, dt, calm);
    this.renderer.render(this.scene, this.camera);
  }

  private pose(next: MotionSample | null, dt: number) {
    // In the result the dancer keeps the last pose while sinking.
    const target = next ?? this.glide?.pose ?? this.shown;
    if (this.glide) this.glide.age += dt;
    const glide = this.glide && this.glide.age < 0.45 ? this.glide : null;
    this.shown =
      glide && target ? blendSamples(glide.pose, target, ease(glide.age / 0.45)) : target;
    if (!glide) this.glide = null;
    const sunk = ease(this.sink);
    const { group } = this.figure;
    group.visible = sunk < 0.999 && this.shown !== null;
    group.position.y = -2.3 * sunk;
    if (group.visible && this.shown) this.figure.update(this.shown, this.seconds * 1000);
    this.puddle.scale.setScalar(Math.max(0.001, PUDDLE_RADIUS * ease(clamp01(this.sink * 2.4))));
    this.puddle.visible = this.sink > 0;
  }

  private ribbonStep(view: StageView, timeMs: number, dt: number, calm: boolean) {
    const { leaving } = this;
    if (leaving) {
      leaving.age += dt;
      const k = 1 - ease(clamp01(leaving.age / SCULPTURE.drawIn));
      if (k > 0 && !calm) {
        this.ribbon.update(leaving.source, {
          ...leaving.shape,
          grow: leaving.shape.grow * k,
        });
        return;
      }
      this.leaving = null;
    }
    this.grow = calm ? 1 : Math.min(1, this.grow + dt / SCULPTURE.grow);
    if (this.still) return;
    const { dance, quality, mode, section } = view;
    quality?.update(mode === "result" ? Infinity : timeMs);
    const at = mode === "result" && section ? section.toMs : timeMs;
    const span =
      mode === "result" && section
        ? (section.toMs - section.fromMs) / 1000
        : SCULPTURE.trailSeconds;
    const source = { path: dance.path, quality, colors: this.colors };
    const shape = { form: FORM[mode], timeMs: at, span, wide: this.wide, grow: ease(this.grow) };
    this.ribbon.update(source, shape);
    this.band = { source, shape };
    this.still = mode === "result" && this.grow === 1;
  }

  private splashStep(dt: number) {
    const s = this.splash;
    if (s) s.age += dt;
    this.drops.visible = !!s && s.age < SPLASH_S;
    if (!s || !this.drops.visible) return;
    const { age } = s;
    for (let i = 0; i < SCULPTURE.drops; i++) {
      const from = (i % 2) * 3;
      const a = noise(i + s.seed * 31) * Math.PI * 2;
      const speed = 0.5 + noise(i * 3 + s.seed) * 1.5;
      const left = 1 - ease(clamp01(age / SPLASH_S));
      const size =
        s.big || i < SCULPTURE.drops / 2 ? (0.012 + noise(i * 7 + s.seed) ** 2 * 0.045) * left : 0;
      this.matrix
        .makeScale(size, size, size)
        .setPosition(
          s.x[from]! + Math.cos(a) * speed * age,
          s.x[from + 1]! + (Math.sin(a) * speed + 0.9) * age - 2.6 * age * age,
          s.x[from + 2]! + (noise(i * 5) - 0.3) * age,
        );
      this.drops.setMatrixAt(i, this.matrix);
    }
    this.drops.instanceMatrix.needsUpdate = true;
  }

  /** Keeps the scene inside the part of the picture that text and buttons leave free. */
  private frame(mode: StageMode, free: Insets, dt: number, calm: boolean) {
    const { width, height, camera } = this;
    const freeW = Math.max(1, width - free.left - free.right);
    const freeH = Math.max(1, height - free.top - free.bottom);
    const isWide = freeW / freeH > WIDE_FROM;
    const goal = { ...BOXES[mode][isWide ? "wide" : "tall"], ...free };
    const k = this.framed && !calm ? 1 - Math.exp(-dt * 3.2) : 1;
    const now = (this.framed ??= { ...goal });
    for (const name of Object.keys(goal) as (keyof typeof goal)[])
      now[name] += (goal[name] - now[name]) * k;
    this.wide += ((isWide ? 1 : 0) - this.wide) * k;

    const half = Math.tan((SCULPTURE.fov * Math.PI) / 360);
    const w = Math.max(1, width - now.left - now.right);
    const h = Math.max(1, height - now.top - now.bottom);
    const dist = Math.max((now.h / 2 / half) * (height / h), (now.w / 2 / half) * (height / w));
    const swing = calm ? 0 : Math.sin(this.seconds * 0.45) * 0.05 * (1 - this.orbit);
    const turn = this.yaw * this.orbit + swing;
    const tilt = TILT.rest + (this.pitch - TILT.rest) * this.orbit;
    camera.aspect = width / height;
    camera.position.set(
      now.x + Math.sin(turn) * Math.cos(tilt) * dist,
      now.y + Math.sin(tilt) * dist,
      Math.cos(turn) * Math.cos(tilt) * dist,
    );
    camera.lookAt(now.x, now.y, 0);
    camera.setViewOffset(
      width,
      height,
      (now.right - now.left) / 2,
      (now.bottom - now.top) / 2,
      width,
      height,
    );
  }

  /** The sculpture as it is turned now, drawn into a new 2D canvas of the given size. */
  picture(width: number, height: number): HTMLCanvasElement {
    const cam = this.camera.clone();
    const half = Math.tan((SCULPTURE.fov * Math.PI) / 360);
    const dist = Math.max(1.75 / half, (1.3 / half) * (height / width));
    cam.clearViewOffset();
    cam.aspect = width / height;
    cam.position.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      0.95 + Math.sin(this.pitch) * dist,
      Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    );
    cam.lookAt(0, 0.95, 0);
    cam.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, cam);
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    // In the same task as the drawing: the picture of the WebGL canvas is gone after it.
    out.getContext("2d")?.drawImage(this.canvas, 0, 0);
    this.resize(this.width, this.height);
    return out;
  }

  /** For tests and measurements. */
  get info() {
    return this.renderer.info.render;
  }

  dispose() {
    this.ribbon.dispose();
    for (const o of this.own) o.dispose();
    this.renderer.dispose();
    // Browsers allow only a few contexts at once, and the pose detection needs one too.
    this.renderer.forceContextLoss();
  }
}
