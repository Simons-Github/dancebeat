import { jointsOf, type Joints, type MotionTrack } from "../coach3d/motion";

/**
 * Where the coach's arms are at every moment of a dance (pure logic, no three.js). The chrome
 * band is a function of this path and the song time, so it never piles up and a seek needs nothing.
 */
const STEP_MS = 1000 / 60;
/** Half width of the centred smoothing window (samples). Centred, so the band never lags. */
const SMOOTH = 4;
/** The joint is the wrist; the band starts this share of the forearm further, in the palm. */
const PALM = 0.3;
const VALUES = 15;

/** Offset of a point within one sample. */
export const POINT = {
  leftHand: 0,
  leftShoulder: 3,
  rightHand: 6,
  rightShoulder: 9,
  chest: 12,
} as const;
export type PathPoint = (typeof POINT)[keyof typeof POINT];

export interface Xyz {
  x: number;
  y: number;
  z: number;
}

export class HandPath {
  private readonly data: Float32Array;
  private readonly count: number;

  constructor(
    track: Pick<MotionTrack, "at">,
    readonly startMs: number,
    readonly endMs: number,
  ) {
    const n = Math.max(2, Math.floor((endMs - startMs) / STEP_MS) + 1);
    this.count = n;
    const raw = new Float32Array(n * VALUES);
    for (let i = 0; i < n; i++) {
      const { pose, pelvis } = track.at(startMs + i * STEP_MS);
      const j = jointsOf(pose, pelvis);
      const palm = (wrist: keyof Joints, elbow: keyof Joints, at: number) => {
        for (const k of [0, 1, 2] as const)
          raw[i * VALUES + at + k] = j[wrist][k] + (j[wrist][k] - j[elbow][k]) * PALM;
      };
      palm("leftWrist", "leftElbow", POINT.leftHand);
      raw.set(j.leftShoulder, i * VALUES + POINT.leftShoulder);
      palm("rightWrist", "rightElbow", POINT.rightHand);
      raw.set(j.rightShoulder, i * VALUES + POINT.rightShoulder);
      raw.set(j.chest, i * VALUES + POINT.chest);
    }
    this.data = new Float32Array(raw.length);
    for (let i = 0; i < n; i++)
      for (let c = 0; c < VALUES; c++) {
        let sum = 0;
        let weight = 0;
        for (let d = -SMOOTH; d <= SMOOTH; d++) {
          const k = Math.min(n - 1, Math.max(0, i + d));
          const w = SMOOTH + 1 - Math.abs(d);
          sum += raw[k * VALUES + c]! * w;
          weight += w;
        }
        this.data[i * VALUES + c] = sum / weight;
      }
  }

  /** Writes one point at `timeMs` into `out`; held at both ends. */
  read(timeMs: number, point: PathPoint, out: Xyz) {
    const f = Math.min(this.count - 1.001, Math.max(0, (timeMs - this.startMs) / STEP_MS));
    const i = Math.floor(f);
    const k = f - i;
    const a = i * VALUES + point;
    const b = a + VALUES;
    const p = this.data;
    out.x = p[a]! + (p[b]! - p[a]!) * k;
    out.y = p[a + 1]! + (p[b + 1]! - p[a + 1]!) * k;
    out.z = p[a + 2]! + (p[b + 2]! - p[a + 2]!) * k;
  }

  /** Mean speed of both hands between two times, in metres per second. */
  liveliness(fromMs: number, toMs: number, stepMs = 100): number {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    let way = 0;
    let steps = 0;
    for (let t = fromMs; t + stepMs <= toMs; t += stepMs, steps++)
      for (const hand of [POINT.leftHand, POINT.rightHand]) {
        this.read(t, hand, a);
        this.read(t + stepMs, hand, b);
        way += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 2;
      }
    return steps ? (way / (steps * stepMs)) * 1000 : 0;
  }
}
