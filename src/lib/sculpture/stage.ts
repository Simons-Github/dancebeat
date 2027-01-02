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

import { SCULPTURE, type SculptureScene } from "@/theme";
import { Figure } from "../coach3d/figure";
import type { MotionSample } from "../coach3d/motion";
import { blendSamples } from "./blend";
import { chromeMaterial, createChromeColors } from "./chrome";
import type { Dance } from "./dance";
import { POINT } from "./path";
import type { CutShot } from "./cuts";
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

export type StageMode = "home" | "setup" | "practice" | "dance" | "result";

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

/** How the camera sees the dancer. Angles in radians, `box` has to fit into the free part. */
interface Shot extends Box {
  turn: number;
  tilt: number;
  roll: number;
  fov: number;
}
/** Chrome around the dancer. None in the menu, where the big title is enough, and in the setup. */
const FORM: Record<StageMode, RibbonForm | null> = {
  home: null,
  setup: null,
  practice: "ahead",
  dance: "trail",
  result: "sculpture",
};
const PRACTICE_SPAN_S = 1.1;
const LEVEL = { turn: 0, tilt: 0.03, roll: 0, fov: SCULPTURE.fov };
const FRONT = { ...LEVEL, tilt: 0.14 };
/** Menu: almost at eye level, so the dancer stands before the title like on a cover. */
const COVER = { turn: 0.12, tilt: 0.1, roll: 0, fov: 26 };
const SHOTS: Record<StageMode, { tall: Shot; wide: Shot }> = {
  home: {
    tall: { ...COVER, x: 0, y: 0.84, w: 1.6, h: 2.1 },
    wide: { ...COVER, x: 0, y: 0.9, w: 2.2, h: 2.25 },
  },
  setup: {
    tall: { ...LEVEL, x: 0, y: 0.9, w: 1.1, h: 2 },
    wide: { ...LEVEL, x: 0, y: 0.9, w: 1.1, h: 2 },
  },
  practice: {
    tall: { ...LEVEL, x: 0, y: 1.05, w: 1.9, h: 2.4 },
    wide: { ...LEVEL, x: 0, y: 1.05, w: 2, h: 2.4 },
  },
  dance: {
    tall: { ...FRONT, x: 0, y: 0.98, w: 1.75, h: 2.4 },
    wide: { ...FRONT, x: 0, y: 0.98, w: 2.6, h: 2.4 },
  },
  result: {
    tall: { ...LEVEL, x: 0, y: 1.25, w: 2.3, h: 2.75 },
    wide: { ...LEVEL, x: 0, y: 1.25, w: 2.3, h: 2.75 },
  },
};
/** Camera of the cuts. `push`: share of the way it moves in while the shot lasts. */
const CUTS: Record<CutShot, Shot & { push: number }> = {
  top: { turn: 0.3, tilt: 1.16, roll: -0.25, fov: 34, x: 0, y: 0.6, w: 2, h: 2.1, push: 0.1 },
  low: { turn: 0.28, tilt: -0.3, roll: 0.16, fov: 56, x: 0, y: 1.05, w: 1.6, h: 2.15, push: 0.07 },
  gold: { turn: 0.1, tilt: -0.3, roll: 0.07, fov: 56, x: 0, y: 1.1, w: 1.6, h: 2, push: 0.1 },
  close: { turn: -0.3, tilt: 0.56, roll: -0.18, fov: 70, x: 0, y: 1, w: 1.5, h: 2, push: 0.06 },
  side: { turn: 0.85, tilt: 0.12, roll: -0.07, fov: 32, x: 0, y: 0.95, w: 1.6, h: 2.2, push: 0.08 },
  face: {
    turn: -0.22,
    tilt: 0.04,
    roll: 0.05,
    fov: 26,
    x: 0,
    y: 1.38,
    w: 1.1,
    h: 1.25,
    push: 0.06,
  },
};
/** Cover in the song list: from the hips to above raised hands. Height of the view in m. */
const PORTRAIT = { y: 1.34, h: 1.3, fov: 20 };
/** The camera never goes through the floor. */
const LOWEST_M = 0.16;
/** Free part wider than this share of its height: room at the sides. */
const WIDE_FROM = 1.05;
const PUDDLE_RADIUS = 0.72;
/** Height angle of the camera: at rest, and the limits when dragging. */
const TILT = { result: 0.1, min: 0.02, max: 1.1 };
const SPLASH_S = 1.1;
/** Song time between two frames beyond this is a jump, not the music playing on. */
const JUMP_MS = 250;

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
 * The scene of "Skulptur + Chrom": coach on an endless floor of which only
 * the shadow shows, chrome band, sculpture. The page behind it is not part of it. Draws only when `render` is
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
  private readonly floor: ShadowMaterial;
  private readonly ground: Mesh;
  private maxPixelRatio = 2;
  private simple = false;
  private width = 1;
  private height = 1;

  private view: StageView | null = null;
  /** The last drawn frame, to put it back after a picture of something else. */
  private last: Parameters<SculptureStage["render"]>[0] | null = null;
  private colors: RibbonColors = ribbonColors(["#ffffff"], "#ffffff");
  private seconds = 0;
  private grow = 0;
  private sink = 0;
  private orbit = 0;
  private yaw = 0;
  private pitch = TILT.result;
  private spin = 0;
  private wide = 0;
  private framed: (Shot & Insets) | null = null;
  /** The chrome of the last great move. */
  private burst: { fromMs: number; toMs: number } | null = null;
  private level = 0;
  /** The band on screen: a change of scene draws it in first. */
  private band: { source: RibbonSource; shape: RibbonShape } | null = null;
  private leaving: { source: RibbonSource; shape: RibbonShape; age: number } | null = null;
  private shown: MotionSample | null = null;
  private glide: { pose: MotionSample; age: number } | null = null;
  /** `x`: where each drop starts. */
  private splash: { age: number; x: Float32Array; big: boolean; seed: number } | null = null;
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
    this.floor = floorLook;
    const floor = new Mesh(floorShape, floorLook);
    floor.receiveShadow = true;
    this.ground = floor;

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
    if (old?.mode === next.mode && old.dance === next.dance && old.quality === next.quality) {
      this.view = next;
      return;
    }
    this.view = next;
    this.burst = null;
    this.level = 0;
    this.still = false;
    if (this.band) this.leaving = { ...this.band, age: 0 };
    this.band = null;
    this.grow = 0;
    if (this.shown) this.glide = { pose: this.shown, age: 0 };
    this.face();
    if (next.mode === "result") {
      // Opened without the game before it: the sculpture is simply there.
      if (!old) this.sink = 1;
    } else this.sink = 0;
    const { scene } = next.dance;
    this.figure.setColors({ accent: scene.accent, secondary: scene.second });
    this.colors = ribbonColors(scene.band, scene.accent);
    this.chrome.uA.value.set(scene.accent);
    this.chrome.uB.value.set(scene.second);
    // A gray shadow looks dirty on a loud page.
    this.floor.color.set(scene.page).multiplyScalar(SCULPTURE.shadowTone);
  }

  /** Turns the view back to the front. */
  face() {
    this.yaw = 0;
    this.spin = 0;
    this.pitch = TILT.result;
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

  /** Turns sculpture or coach by dragging, in pixels. */
  drag(move: { x: number; y: number }) {
    this.spin = 0;
    this.yaw -= move.x * SCULPTURE.turnPerPx;
    this.pitch = Math.min(
      TILT.max,
      Math.max(TILT.min, this.pitch + move.y * SCULPTURE.turnPerPx * 0.6),
    );
  }

  /**
   * Drops fly off the hands: a move was hit. Starts when the judgement arrives. `great` ones throw
   * out chrome as well; the next one in time keeps it flowing.
   */
  hit(timeMs: number, { great, gold }: { great: boolean; gold: boolean }) {
    if (!this.view) return;
    const x = new Float32Array(SCULPTURE.drops * 3);
    for (let i = 0; i < SCULPTURE.drops; i++) {
      this.view.dance.path.read(timeMs, i % 2 ? POINT.rightHand : POINT.leftHand, this.point);
      this.point.toArray(x, i * 3);
    }
    this.spray(x, great);
    if (!great) return;
    const { burst } = SCULPTURE;
    const toMs = timeMs + (gold ? burst.gold : burst.perfect) * 1000;
    const on = this.burst && timeMs < this.burst.toMs ? this.burst : null;
    this.burst = { fromMs: on?.fromMs ?? timeMs, toMs: Math.max(toMs, on?.toMs ?? 0) };
  }

  private spray(x: Float32Array, big: boolean) {
    this.splash = { age: 0, x, big, seed: (this.splash?.seed ?? 0) + 1 };
  }

  /** `calm`: reduced motion, nothing moves on its own. */
  render(opts: {
    timeMs: number;
    dt: number;
    free: Insets;
    calm?: boolean;
    dragging?: boolean;
    /** A shot of its own instead of the view of the mode; `k`: 0..1, how far it has run. */
    cut?: { shot: CutShot; k: number } | null;
  }) {
    const { view } = this;
    if (!view) return;
    this.last = opts;
    const { dance, mode } = view;
    const { free, calm = false, cut = null } = opts;
    const dt = Math.min(0.1, Math.max(0, opts.dt));
    const result = mode === "result";
    this.seconds += dt;
    this.sink = clamp01(this.sink + (result ? dt / (calm ? 0.01 : SCULPTURE.sink) : -dt / 0.9));
    const turnable = result || mode === "practice";
    this.orbit += ((turnable ? 1 : 0) - this.orbit) * (1 - Math.exp(-dt * 3));

    this.pose(result ? null : dance.track.at(opts.timeMs), dt);
    this.ribbonStep(view, opts.timeMs, dt, calm);
    this.splashStep(dt);

    if (result && !opts.dragging && !calm) this.spin = Math.min(1, this.spin + dt);
    if (!opts.dragging) this.yaw += dt * SCULPTURE.spin * this.spin;
    this.frame(mode, free, dt, calm);
    if (cut && !calm) this.cutTo(cut.shot, cut.k, free);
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

  /** 0..1, how far the chrome of the last great move is out. */
  private burstStep(timeMs: number, dt: number): number {
    const { rise, fall } = SCULPTURE.burst;
    // A restart or a jump back: that move is still to come.
    if (this.burst && timeMs < this.burst.fromMs - JUMP_MS) {
      this.burst = null;
      this.level = 0;
    }
    if (this.burst && timeMs < this.burst.toMs) this.level = Math.min(1, this.level + dt / rise);
    else {
      if (this.burst) this.dissolve();
      this.burst = null;
      this.level = Math.max(0, this.level - dt / fall);
    }
    return this.level;
  }

  /** The chrome breaks up into drops along the band. */
  private dissolve() {
    const x = new Float32Array(SCULPTURE.drops * 3);
    for (let i = 0; i < SCULPTURE.drops; i++)
      this.ribbon.point(0.1 + 0.75 * noise(i * 5), i % 2, this.point).toArray(x, i * 3);
    this.spray(x, true);
  }

  private ribbonStep(view: StageView, timeMs: number, dt: number, calm: boolean) {
    const { leaving } = this;
    const form = FORM[view.mode];
    const level = view.mode === "dance" ? this.burstStep(timeMs, dt) : 1;
    const { mesh } = this.ribbon;
    mesh.visible = leaving !== null || (form !== null && level > 0);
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
    if (!form || level === 0) {
      // Nothing to draw in when the next scene comes.
      this.band = null;
      mesh.visible = false;
      return;
    }
    this.grow = calm ? 1 : Math.min(1, this.grow + dt / SCULPTURE.grow);
    if (this.still) return;
    const { dance, quality, mode, section } = view;
    quality?.update(mode === "result" ? Infinity : timeMs);
    const at = mode === "result" && section ? section.toMs : timeMs;
    const reward = mode === "dance";
    const span =
      mode === "result" && section
        ? (section.toMs - section.fromMs) / 1000
        : reward
          ? SCULPTURE.burst.span * (0.3 + 0.7 * ease(level))
          : PRACTICE_SPAN_S;
    const source: RibbonSource = { path: dance.path, quality, colors: this.colors };
    if (dance.wrap) source.wrap = dance.wrap;
    const grow = ease(reward ? level : this.grow);
    const shape = { form, timeMs: at, span, wide: this.wide, grow };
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
      const from = i * 3;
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
    const freeW = Math.max(1, this.width - free.left - free.right);
    const freeH = Math.max(1, this.height - free.top - free.bottom);
    const isWide = freeW / freeH > WIDE_FROM;
    const goal = { ...SHOTS[mode][isWide ? "wide" : "tall"], ...free };
    const k = this.framed && !calm ? 1 - Math.exp(-dt * 3.2) : 1;
    const now = (this.framed ??= { ...goal });
    for (const name of Object.keys(goal) as (keyof typeof goal)[])
      now[name] += (goal[name] - now[name]) * k;
    this.wide += ((isWide ? 1 : 0) - this.wide) * k;
    const swing = calm ? 0 : Math.sin(this.seconds * 0.45) * 0.05 * (1 - this.orbit);
    this.aim(
      {
        ...now,
        turn: now.turn + (this.yaw - now.turn) * this.orbit + swing,
        tilt: now.tilt + (this.pitch - now.tilt) * this.orbit,
      },
      now,
    );
  }

  /** A hard cut: this frame is seen from somewhere else, following the dancer. */
  private cutTo(name: CutShot, k: number, free: Insets) {
    const shot = CUTS[name];
    const [x = 0, , z = 0] = this.shown?.pelvis ?? [];
    const near = 1 - shot.push * k;
    this.aim(
      { ...shot, x: x * 0.85, w: shot.w * near, h: shot.h * near, turn: shot.turn - 0.08 * k },
      free,
      z * 0.85,
    );
  }

  private aim(shot: Shot, free: Insets, z = 0) {
    const { width, height, camera } = this;
    const half = Math.tan((shot.fov * Math.PI) / 360);
    const w = Math.max(1, width - free.left - free.right);
    const h = Math.max(1, height - free.top - free.bottom);
    const dist = Math.max((shot.h / 2 / half) * (height / h), (shot.w / 2 / half) * (height / w));
    camera.fov = shot.fov;
    camera.aspect = width / height;
    camera.position.set(
      shot.x + Math.sin(shot.turn) * Math.cos(shot.tilt) * dist,
      Math.max(LOWEST_M, shot.y + Math.sin(shot.tilt) * dist),
      z + Math.cos(shot.turn) * Math.cos(shot.tilt) * dist,
    );
    camera.lookAt(shot.x, shot.y, z);
    camera.rotateZ(shot.roll);
    camera.setViewOffset(
      width,
      height,
      (free.right - free.left) / 2,
      (free.bottom - free.top) / 2,
      width,
      height,
    );
    camera.updateMatrixWorld();
  }

  /** The sculpture as it is turned now, drawn into a new 2D canvas of the given size. */
  picture(width: number, height: number): HTMLCanvasElement {
    // A little below the middle of the sculpture: it stays clear of the title under it.
    const middle = 0.84;
    const cam = this.camera.clone();
    cam.fov = SCULPTURE.fov;
    const half = Math.tan((SCULPTURE.fov * Math.PI) / 360);
    const dist = Math.max(1.75 / half, (1.3 / half) * (height / width));
    cam.clearViewOffset();
    cam.aspect = width / height;
    cam.position.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      middle + Math.sin(this.pitch) * dist,
      Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    );
    cam.lookAt(0, middle, 0);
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

  /**
   * The dancer from the hips up in the pose and colors of another song, on a clear ground, as a new
   * 2D canvas (covers of the song list). The frame on screen is drawn again in the same task, so
   * nothing flickers.
   */
  portrait(
    { pose, scene }: { pose: MotionSample; scene: SculptureScene },
    width: number,
    height: number,
  ): HTMLCanvasElement {
    const { figure, puddle, drops, ground } = this;
    const parts = [this.ribbon.mesh, puddle, drops, ground, figure.group];
    const seen = parts.map((p) => p.visible);
    for (const p of parts) p.visible = p === figure.group;
    const { y } = figure.group.position;
    figure.group.position.y = 0;
    figure.setColors({ accent: scene.accent, secondary: scene.second });
    figure.update(pose, 0);

    const [x = 0, , z = 0] = pose.pelvis;
    const cam = this.camera.clone();
    cam.clearViewOffset();
    cam.fov = PORTRAIT.fov;
    cam.aspect = width / height;
    const dist = PORTRAIT.h / 2 / Math.tan((PORTRAIT.fov * Math.PI) / 360);
    cam.position.set(x, PORTRAIT.y, z + dist);
    cam.lookAt(x, PORTRAIT.y, z);
    cam.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, cam);
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    out.getContext("2d")?.drawImage(this.canvas, 0, 0);

    parts.forEach((p, i) => (p.visible = seen[i] ?? true));
    figure.group.position.y = y;
    const own = this.view?.dance.scene;
    if (own) figure.setColors({ accent: own.accent, secondary: own.second });
    this.resize(this.width, this.height);
    if (this.last) this.render({ ...this.last, dt: 0 });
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
