import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, Vector3 } from "three";
import { chromeMaterial } from "./chrome";
import type { Dance } from "./dance";

const RING = 14;

/** How the ribbon leaves the dancer. Weights of the three forms add up to 1. */
export interface RibbonShape {
  timeMs: number;
  /** Seconds of the dance that the ribbon keeps. */
  span: number;
  home: number;
  dance: number;
  sculpture: number;
  /** 1: shows where the hands go next (practice) instead of where they were. */
  ahead: number;
  /** The dance repeats without a gap. */
  loop: boolean;
  /** Width of the picture divided by its height. */
  aspect: number;
  width: number;
  /** 0..1: the band grows in again after it turned around (practice on or off). */
  grow: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Two bands of liquid metal, one per arm. A pure function of the song time: nothing piles up. */
export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ReturnType<typeof chromeMaterial>>;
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
  private readonly form = new Vector3();
  private readonly color = new Color();
  private band: Color[] = [];
  private readonly hands = [new Color(), new Color("#ffffff")];

  constructor(private readonly rows: number) {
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
    const m = chromeMaterial();
    m.side = 2;
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** `hand`: color of the left hand while practicing; the right one is silver. */
  setBand(colors: readonly string[], hand: string) {
    this.hands[0]!.set(hand);
    this.band = colors.map((c) => new Color(c));
  }

  /** Moves a point of the arm to its place in the ribbon, `age` seconds after the movement. */
  private place(p: Vector3, age: number, arm: number, s: RibbonShape) {
    const { x, y, z } = p;
    const back = 0.3 * (1 - Math.exp(-age * 5));
    const wide = smooth(0.7, 1.5, s.aspect);
    this.form.set(0, 0, 0);
    if (s.home > 0.001) {
      const a = age * 1.15 + arm * 2.6;
      this.form.x += s.home * (x + Math.sin(a) * age * (0.1 + 0.12 * wide));
      this.form.y += s.home * (y + age * 0.06 + Math.sin(a * 0.8) * 0.05 * age);
      this.form.z += s.home * (z - back - age * 0.34);
    }
    if (s.dance > 0.001) {
      this.form.x += s.dance * (x - age * 0.46 * wide + Math.sin(age * 0.9) * 0.2 * (1 - wide));
      this.form.y += s.dance * (y + age * age * 0.006 + age * 0.05 * (1 - wide));
      this.form.z += s.dance * (z - back - age * (0.22 + 0.24 * (1 - wide)));
    }
    if (s.sculpture > 0.001) {
      const u = Math.min(1, age / s.span);
      const turn = u * Math.PI * 2 * 2.35;
      const lx = (x - this.chest.x) * 0.68;
      const lz = (z - this.chest.z) * 0.68 + 0.56 - 0.15 * u;
      const c = Math.cos(turn);
      const d = Math.sin(turn);
      this.form.x += s.sculpture * (lx * c + lz * d);
      this.form.y += s.sculpture * (0.42 + (1 - u) * 1.75 + (y - this.chest.y) * 0.56);
      this.form.z += s.sculpture * (lz * c - lx * d);
    }
    if (s.ahead > 0.001) {
      this.form.x += s.ahead * x;
      this.form.y += s.ahead * y;
      this.form.z += s.ahead * (z + 0.05 + age * 0.16);
    }
    p.copy(this.form);
  }

  /** Middle of the band at share `f` of its length. */
  point(f: number, arm: number, out: Vector3) {
    const v = (arm * this.rows + Math.round(f * (this.rows - 1))) * RING * 3;
    const w = v + (RING / 2) * 3;
    const p = this.position;
    return out.set((p[v]! + p[w]!) / 2, (p[v + 1]! + p[w + 1]!) / 2, (p[v + 2]! + p[w + 2]!) / 2);
  }

  update(dance: Dance, s: RibbonShape) {
    const { rows } = this;
    const length = dance.end - dance.start;
    for (let arm = 0; arm < 2; arm++) {
      this.flatLast.set(0, 0, 0);
      for (let i = 0; i < rows; i++) {
        const f = i / (rows - 1);
        const age = s.span * (f + (f * f - f) * 0.35 * (1 - s.sculpture));
        const raw = s.timeMs + (s.ahead ? age : -age) * 1000;
        const t = s.loop ? dance.wrap(raw) : raw;
        const quality = dance.qualityAt(t);
        dance.read(t, 12, this.chest);
        dance.read(t, arm * 6, this.hand);
        dance.read(t, arm * 6 + 3, this.inner);
        // From a drop at the fingers to the whole arm, thin again at the far end.
        const before = s.loop ? 1 : smooth(0, 500, t - dance.start);
        const taper = smooth(0, 0.45, age) * smooth(0, 0.16, 1 - f) * before;
        const reach = (0.16 + 0.76 * quality) * s.width * s.grow * taper;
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
          (1 - 0.5 * s.ahead) *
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
        const c = Math.min(2.999, Math.max(0, ((t - dance.start) / length) * 3 + arm * 0.6) % 3);
        const ci = Math.floor(c);
        this.color.lerpColors(this.band[ci]!, this.band[ci + 1]!, smooth(0.15, 0.85, c - ci));
        // While practicing each hand keeps its own color.
        if (s.ahead > 0) this.color.lerp(this.hands[arm]!, s.ahead);
        let shine = 0.25 + 0.75 * smooth(0.1, 0.55, quality);
        // Plain color against silver: on a thin thread two kinds of chrome look the same.
        if (s.ahead > 0 && arm === 0) shine *= 1 - 0.85 * s.ahead;
        for (let k = 0; k < RING; k++) {
          const a = (k / RING) * Math.PI * 2;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const v = (arm * rows + i) * RING + k;
          const side = cos;
          const up = sin * thick;
          this.position[v * 3] = this.center.x + this.across.x * side + this.flat.x * up;
          this.position[v * 3 + 1] = this.center.y + this.across.y * side + this.flat.y * up;
          this.position[v * 3 + 2] = this.center.z + this.across.z * side + this.flat.z * up;
          const ns = cos / (half * half || 1);
          const nu = sin / (thick || 1);
          let nx = this.across.x * ns + this.flat.x * nu;
          let ny = this.across.y * ns + this.flat.y * nu;
          let nz = this.across.z * ns + this.flat.z * nu;
          const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nx /= len;
          ny /= len;
          nz /= len;
          this.normal[v * 3] = nx;
          this.normal[v * 3 + 1] = ny;
          this.normal[v * 3 + 2] = nz;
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
}
