import { Figure } from "@/lib/coach3d/figure";
import { MotionTrack, type Joints, type MotionSample } from "@/lib/coach3d/motion";
import type { Choreography } from "@/lib/types";
import { LENGTH_MS, type PrototypeSong } from "./songs";

const RATE = 60;
const STEP = 1000 / RATE;
/** Half width of the centred smoothing window (samples). Centred, so the ribbon never lags. */
const SMOOTH = 4;
const BLEND_MS = 600;

export type Rating = "PERFECT" | "SUPER" | "X";
export interface Hit {
  timeMs: number;
  rating: Rating;
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export function blend(a: MotionSample, b: MotionSample, k: number): MotionSample {
  const bones = { ...a.pose.bones };
  for (const id of Object.keys(bones) as (keyof typeof bones)[]) {
    const p = a.pose.bones[id];
    const q = b.pose.bones[id];
    const v = p.map((x, i) => mix(x, q[i]!, k));
    const len = Math.hypot(...v) || 1;
    bones[id] = [v[0]! / len, v[1]! / len, v[2]! / len];
  }
  const turn = ((((b.pose.yawDeg - a.pose.yawDeg + 180) % 360) + 360) % 360) - 180;
  return {
    pose: { yawDeg: a.pose.yawDeg + turn * k, bones },
    pelvis: [0, 1, 2].map((i) => mix(a.pelvis[i]!, b.pelvis[i]!, k)) as [number, number, number],
  };
}

/** Hand and shoulder paths of one song section, sampled once. Everything else reads from here. */
export class Dance {
  readonly start: number;
  readonly end: number;
  readonly count: number;
  /** Per sample: left hand, left shoulder, right hand, right shoulder, chest (xyz each). */
  readonly path: Float32Array;
  readonly moves: number[];
  /** How well each moment was danced, 0..1 (simulated). */
  readonly quality: Float32Array;
  hits: Hit[] = [];
  private readonly track: MotionTrack;

  constructor(choreo: Choreography, song: PrototypeSong, probe: Figure) {
    this.track = new MotionTrack(choreo.frames);
    this.start = song.startMs;
    this.end = song.startMs + LENGTH_MS;
    this.count = Math.floor(LENGTH_MS / STEP) + 1;
    const raw = new Float32Array(this.count * 15);
    for (let i = 0; i < this.count; i++) {
      probe.update(this.at(this.start + i * STEP), 0);
      const j = probe.joints!;
      const arm = (hand: keyof Joints, elbow: keyof Joints, at: number) => {
        // The joint is the wrist: go on into the palm.
        for (let k = 0; k < 3; k++)
          raw[i * 15 + at + k] = j[hand][k]! + (j[hand][k]! - j[elbow][k]!) * 0.3;
      };
      arm("leftWrist", "leftElbow", 0);
      raw.set(j.leftShoulder, i * 15 + 3);
      arm("rightWrist", "rightElbow", 6);
      raw.set(j.rightShoulder, i * 15 + 9);
      raw.set(j.chest, i * 15 + 12);
    }
    this.path = new Float32Array(raw.length);
    for (let i = 0; i < this.count; i++)
      for (let c = 0; c < 15; c++) {
        let sum = 0;
        let weight = 0;
        for (let d = -SMOOTH; d <= SMOOTH; d++) {
          const k = Math.min(this.count - 1, Math.max(0, i + d));
          const w = SMOOTH + 1 - Math.abs(d);
          sum += raw[k * 15 + c]! * w;
          weight += w;
        }
        this.path[i * 15 + c] = sum / weight;
      }
    this.moves = [];
    for (const m of choreo.moves)
      if (
        m.timeMs > this.start + 1200 &&
        m.timeMs < this.end - 600 &&
        m.timeMs - (this.moves.at(-1) ?? 0) > 900
      )
        this.moves.push(m.timeMs);
    this.quality = new Float32Array(this.count).fill(0.85);
  }

  /** Motion at `timeMs`; the last moments blend into the first ones, so the section can loop. */
  at(timeMs: number): MotionSample {
    const now = this.track.at(timeMs);
    const left = this.end - timeMs;
    if (left > BLEND_MS) return now;
    const k = 1 - Math.max(0, left) / BLEND_MS;
    return blend(now, this.track.at(this.start), k * k * (3 - 2 * k));
  }

  /** Reads one path point (offset 0, 3, 6, 9 or 12) into `out`. */
  read(timeMs: number, offset: number, out: { x: number; y: number; z: number }) {
    const f = Math.min(this.count - 1.001, Math.max(0, (timeMs - this.start) / STEP));
    const i = Math.floor(f);
    const k = f - i;
    const a = i * 15 + offset;
    const p = this.path;
    out.x = mix(p[a]!, p[a + 15]!, k);
    out.y = mix(p[a + 1]!, p[a + 16]!, k);
    out.z = mix(p[a + 2]!, p[a + 17]!, k);
  }

  /** Same moment inside the section, for a dance that repeats. */
  wrap(timeMs: number) {
    const length = this.end - this.start;
    return this.start + ((((timeMs - this.start) % length) + length) % length);
  }

  qualityAt(timeMs: number) {
    const i = Math.round((timeMs - this.start) / STEP);
    return this.quality[Math.min(this.count - 1, Math.max(0, i))]!;
  }

  /** Invents how the dance went. There is no camera in this prototype. */
  simulate(player: "good" | "shaky") {
    const [perfect, fine] = player === "good" ? [0.72, 0.95] : [0.3, 0.65];
    this.hits = this.moves.map((timeMs) => {
      const r = Math.random();
      return { timeMs, rating: r < perfect ? "PERFECT" : r < fine ? "SUPER" : "X" };
    });
    const level = { PERFECT: 1, SUPER: 0.66, X: 0.04 };
    for (let i = 0; i < this.count; i++) {
      const t = this.start + i * STEP;
      let sum = 0.0001 * 0.7;
      let weight = 0.0001;
      for (const h of this.hits) {
        const d = (t - h.timeMs) / 420;
        if (Math.abs(d) > 4) continue;
        const w = Math.exp(-d * d);
        sum += level[h.rating] * w;
        weight += w;
      }
      this.quality[i] = sum / weight;
    }
  }

  forget() {
    this.hits = [];
    this.quality.fill(0.85);
  }
}
