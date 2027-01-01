import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  Vector3,
  type ShaderMaterial,
} from "three";

import { SCULPTURE } from "@/theme";
import { chromeMaterial, type ChromeColors } from "./chrome";
import { POINT, type HandPath } from "./path";
import type { DanceQuality } from "./quality";

/** Points around the band. */
const RING = 14;
/** The same for every ring of the band, and there are over a thousand in each frame. */
const COS = Float64Array.from({ length: RING }, (_, k) => Math.cos((k / RING) * Math.PI * 2));
const SIN = Float64Array.from({ length: RING }, (_, k) => Math.sin((k / RING) * Math.PI * 2));
/** Turns of the sculpture from top to bottom. */
const TURNS = 2.35;

/**
 * `home`: long calm train behind the dancer. `trail`: where the hands were. `sculpture`: a
 * stretch of the dance wound up into a spiral. `ahead`: where the hands go next (practice).
 */
export type RibbonForm = "home" | "trail" | "sculpture" | "ahead";

export interface RibbonShape {
  form: RibbonForm;
  timeMs: number;
  /** Seconds of the dance in the band. */
  span: number;
  /** 0 = upright picture, 1 = wide picture: there the trail runs off sideways. */
  wide: number;
  /** 0..1, how far the band has grown out of the hands. */
  grow: number;
}

export interface RibbonColors {
  /** Along the dance, over and over. */
  band: readonly Color[];
  /** Left hand in practice; the right one is silver. */
  hand: Color;
}
export const ribbonColors = (band: readonly string[], hand: string): RibbonColors => ({
  band: band.map((c) => new Color(c)),
  hand: new Color(hand),
});
const SILVER = new Color("#ffffff");

/** What the band is made from. */
export interface RibbonSource {
  path: HandPath;
  colors: RibbonColors;
  /** Null: shining throughout (menu, practice). */
  quality: Pick<DanceQuality, "at"> | null;
  /** Maps a time to one inside the path, for a dance that repeats. */
  wrap?: (timeMs: number) => number;
}

const EVEN = 0.85;
/** Width of the thread that shows the way in practice. */
const THREAD = 0.1;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Two bands of liquid metal, one per arm. A pure function of the song time: nothing piles up. */
export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly position: Float32Array;
  private readonly normal: Float32Array;
  private readonly tint: Float32Array;
  private readonly hand = new Vector3();
  private readonly inner = new Vector3();
  private readonly chest = new Vector3();
  private readonly center = new Vector3();
  private readonly last = new Vector3();
  private readonly along = new Vector3();
  private readonly flat = new Vector3();
  private readonly flatLast = new Vector3();
  private readonly across = new Vector3();
  private readonly color = new Color();

  constructor(
    private readonly rows: number,
    chrome: ChromeColors,
  ) {
    const n = rows * RING * 2;
    this.position = new Float32Array(n * 3);
    this.normal = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 4);
    const index = new Uint32Array((rows - 1) * RING * 6 * 2);
    let o = 0;
    for (let arm = 0; arm < 2; arm++)
      for (let i = 0; i < rows - 1; i++)
        for (let k = 0; k < RING; k++) {
          const a = (arm * rows + i) * RING + k;
          const b = (arm * rows + i) * RING + ((k + 1) % RING);
          index.set([a, b, a + RING, b, b + RING, a + RING], o);
          o += 6;
        }
    const g = new BufferGeometry();
    const add = (name: string, data: Float32Array, size: number) =>
      g.setAttribute(name, new BufferAttribute(data, size).setUsage(DynamicDrawUsage));
    add("position", this.position, 3);
    add("normal", this.normal, 3);
    add("tint", this.tint, 4);
    g.setIndex(new BufferAttribute(index, 1));
    const m = chromeMaterial(chrome);
    m.side = DoubleSide;
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** Moves a point of the arm to its place in the band, `age` seconds after the movement. */
  private place(p: Vector3, age: number, arm: number, s: RibbonShape) {
    const { x, y, z } = p;
    const back = 0.3 * (1 - Math.exp(-age * 5));
    const { wide } = s;
    if (s.form === "home") {
      const a = age * 1.15 + arm * 2.6;
      p.set(
        x + Math.sin(a) * age * (0.1 + 0.12 * wide),
        y + age * 0.06 + Math.sin(a * 0.8) * 0.05 * age,
        z - back - age * 0.34,
      );
    } else if (s.form === "trail") {
      p.set(
        x - age * 0.46 * wide + Math.sin(age * 0.9) * 0.2 * (1 - wide),
        y + age * age * 0.006 + age * 0.05 * (1 - wide),
        z - back - age * (0.22 + 0.24 * (1 - wide)),
      );
    } else if (s.form === "sculpture") {
      const u = Math.min(1, age / s.span);
      const turn = u * Math.PI * 2 * TURNS;
      const lx = (x - this.chest.x) * 0.68;
      const lz = (z - this.chest.z) * 0.68 + 0.56 - 0.15 * u;
      const c = Math.cos(turn);
      const d = Math.sin(turn);
      p.set(lx * c + lz * d, 0.42 + (1 - u) * 1.75 + (y - this.chest.y) * 0.56, lz * c - lx * d);
    } else p.z = z + 0.05 + age * 0.16;
  }

  /** Middle of the band at share `f` of its length. */
  point(f: number, arm: number, out: Vector3) {
    const v = (arm * this.rows + Math.round(f * (this.rows - 1))) * RING * 3;
    const w = v + (RING / 2) * 3;
    const p = this.position;
    return out.set((p[v]! + p[w]!) / 2, (p[v + 1]! + p[w + 1]!) / 2, (p[v + 2]! + p[w + 2]!) / 2);
  }

  update({ path, quality: danced, wrap, colors }: RibbonSource, s: RibbonShape) {
    const { rows } = this;
    const { band } = colors;
    const ahead = s.form === "ahead";
    const even = s.form === "sculpture" ? 0 : 0.35;
    const width = ahead ? THREAD : 1;
    for (let arm = 0; arm < 2; arm++) {
      const handAt = arm ? POINT.rightHand : POINT.leftHand;
      const shoulderAt = arm ? POINT.rightShoulder : POINT.leftShoulder;
      this.flatLast.set(0, 0, 0);
      for (let i = 0; i < rows; i++) {
        const f = i / (rows - 1);
        const age = s.span * (f + (f * f - f) * even);
        const raw = s.timeMs + (ahead ? age : -age) * 1000;
        const t = wrap ? wrap(raw) : raw;
        const quality = danced ? danced.at(t) : EVEN;
        path.read(t, POINT.chest, this.chest);
        path.read(t, handAt, this.hand);
        path.read(t, shoulderAt, this.inner);
        // From a drop at the fingers to the whole arm, thin again at the far end.
        const before = wrap ? 1 : smooth(0, 500, t - path.startMs);
        const taper = smooth(0, 0.45, age) * smooth(0, 0.16, 1 - f) * before;
        const reach = (0.16 + 0.76 * quality) * width * s.grow * taper;
        this.inner.lerpVectors(this.hand, this.inner, reach);
        this.place(this.hand, age, arm, s);
        this.place(this.inner, age, arm, s);
        this.center.addVectors(this.hand, this.inner).multiplyScalar(0.5);
        this.across.subVectors(this.hand, this.inner).multiplyScalar(0.5);
        if (i === 0) this.along.set(0, 0, -1);
        else if (this.center.distanceToSquared(this.last) > 1e-10)
          this.along.subVectors(this.center, this.last);
        this.last.copy(this.center);
        const thick =
          (0.012 + 0.03 * quality) *
          (s.grow * 0.999 + 0.001) *
          (ahead ? 0.5 : 1) *
          (0.35 + 0.65 * smooth(0, 0.3, age)) *
          smooth(0, 0.08, 1 - f) *
          (before * 0.999 + 0.001) *
          (1 + 0.45 * Math.sin(t * 0.0062 + arm * 2) * Math.sin(t * 0.0023));
        this.flat.crossVectors(this.across, this.along);
        if (this.flat.lengthSq() < 1e-14) this.flat.copy(this.flatLast);
        this.flat.normalize();
        // Keep the same side up: otherwise the band would snap over when the arm turns.
        if (i > 0) {
          if (this.flat.dot(this.flatLast) < 0) this.flat.negate();
          this.flat.lerp(this.flatLast, 0.55).normalize();
        }
        this.flatLast.copy(this.flat);
        let half = this.across.length();
        if (half < thick) {
          // A round thread instead of a flat band.
          this.across.crossVectors(this.along, this.flat).normalize().multiplyScalar(thick);
          half = thick;
        }
        let shine = 0.25 + 0.75 * smooth(0.1, 0.55, quality);
        if (ahead) {
          this.color.copy(arm ? SILVER : colors.hand);
          // Plain color against silver: on a thin thread two kinds of chrome look the same.
          if (arm === 0) shine *= 0.15;
        } else {
          const turns = (t - path.startMs) / (SCULPTURE.colorSeconds * 1000) + 1;
          const c = (turns * band.length + arm * 0.6) % band.length;
          const ci = Math.floor(c);
          this.color.lerpColors(
            band[ci]!,
            band[(ci + 1) % band.length]!,
            smooth(0.15, 0.85, c - ci),
          );
        }
        for (let k = 0; k < RING; k++) {
          const cos = COS[k]!;
          const sin = SIN[k]!;
          const v = (arm * rows + i) * RING + k;
          const up = sin * thick;
          this.position[v * 3] = this.center.x + this.across.x * cos + this.flat.x * up;
          this.position[v * 3 + 1] = this.center.y + this.across.y * cos + this.flat.y * up;
          this.position[v * 3 + 2] = this.center.z + this.across.z * cos + this.flat.z * up;
          const ns = cos / (half * half || 1);
          const nu = sin / (thick || 1);
          const nx = this.across.x * ns + this.flat.x * nu;
          const ny = this.across.y * ns + this.flat.y * nu;
          const nz = this.across.z * ns + this.flat.z * nu;
          const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          this.normal[v * 3] = nx / len;
          this.normal[v * 3 + 1] = ny / len;
          this.normal[v * 3 + 2] = nz / len;
          this.tint[v * 4] = this.color.r;
          this.tint[v * 4 + 1] = this.color.g;
          this.tint[v * 4 + 2] = this.color.b;
          this.tint[v * 4 + 3] = shine;
        }
      }
    }
    for (const name of ["position", "normal", "tint"])
      (this.mesh.geometry.attributes[name] as BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
