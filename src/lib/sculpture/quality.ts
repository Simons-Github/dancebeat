import type { Move, Rating } from "../types";

/**
 * How well each moment was danced, 0..1, from the judgements of the moves (pure logic). It sets
 * width and shine of the chrome band. A move is judged only after its window, when the band has
 * already left the hand: the judgement then flows into that stretch instead of jumping in.
 */
const STEP_MS = 50;
/** Before a judgement arrives, and for moves that do not count. */
export const NEUTRAL = 0.85;
const LEVEL: Record<Rating, number> = { PERFECT: 1, SUPER: 0.8, GOOD: 0.58, OK: 0.34, X: 0.04 };
/** A judgement flows in over this much song time. */
const EASE_MS = 300;
/** Reach of a move, as a share of the usual distance between two moves, and its limits (ms). */
const REACH = { share: 0.42, min: 150, max: 420 };
/** Beyond this many reaches a move has no influence. */
const FAR = 3;

const ease = (x: number) => x * x * (3 - 2 * x);

export class DanceQuality {
  private readonly samples: Float32Array;
  private readonly reachMs: number;
  /** Judged moves: index → level and the song time at which it was judged. */
  private readonly judged = new Map<number, { level: number; atMs: number }>();
  private flowing = new Set<number>();

  constructor(
    private readonly moves: readonly Pick<Move, "timeMs">[],
    readonly startMs: number,
    readonly endMs: number,
  ) {
    const gaps = moves.slice(1).map((m, i) => m.timeMs - moves[i]!.timeMs);
    gaps.sort((a, b) => a - b);
    const usual = gaps[Math.floor(gaps.length / 2)] ?? 1000;
    this.reachMs = Math.min(REACH.max, Math.max(REACH.min, usual * REACH.share));
    this.samples = new Float32Array(Math.max(2, Math.ceil((endMs - startMs) / STEP_MS) + 1)).fill(
      NEUTRAL,
    );
  }

  judge(index: number, rating: Rating, nowMs: number) {
    if (!this.moves[index]) return;
    this.judged.set(index, { level: LEVEL[rating], atMs: nowMs });
    this.flowing.add(index);
  }

  /** Lets new judgements flow in. Call once per frame; costs nothing while nothing is new. */
  update(nowMs: number) {
    for (const index of this.flowing) {
      const done = nowMs - this.judged.get(index)!.atMs >= EASE_MS;
      const at = this.moves[index]!.timeMs;
      const reach = this.reachMs * FAR;
      const from = Math.max(0, Math.ceil((at - reach - this.startMs) / STEP_MS));
      const to = Math.min(
        this.samples.length - 1,
        Math.floor((at + reach - this.startMs) / STEP_MS),
      );
      for (let i = from; i <= to; i++) this.samples[i] = this.compute(i, index, nowMs);
      if (done) this.flowing.delete(index);
    }
  }

  /** Sample `i`: mean of the moves around it, the nearer the heavier. `near`: a move close by. */
  private compute(i: number, near: number, nowMs: number): number {
    const t = this.startMs + i * STEP_MS;
    // A little weight for neutral, so the band returns to it far away from every move.
    let weight = 0.002;
    let sum = weight * NEUTRAL;
    const add = (k: number) => {
      const d = (t - this.moves[k]!.timeMs) / this.reachMs;
      if (Math.abs(d) > FAR) return false;
      const w = Math.exp(-d * d);
      const hit = this.judged.get(k);
      const share = hit ? ease(Math.min(1, Math.max(0, (nowMs - hit.atMs) / EASE_MS))) : 0;
      sum += w * (hit ? NEUTRAL + (hit.level - NEUTRAL) * share : NEUTRAL);
      weight += w;
      return true;
    };
    // Samples reach up to FAR from `near`, and other moves up to FAR beyond that.
    const limit = this.reachMs * FAR * 2;
    const mid = this.moves[near]!.timeMs;
    for (let k = near; k >= 0 && mid - this.moves[k]!.timeMs <= limit; k--) add(k);
    for (let k = near + 1; k < this.moves.length && this.moves[k]!.timeMs - mid <= limit; k++)
      add(k);
    return sum / weight;
  }

  at(timeMs: number): number {
    const f = Math.min(this.samples.length - 1.001, Math.max(0, (timeMs - this.startMs) / STEP_MS));
    const i = Math.floor(f);
    return this.samples[i]! + (this.samples[i + 1]! - this.samples[i]!) * (f - i);
  }

  /** Every judgement counts in full at once (end of the game). */
  settle() {
    this.update(Infinity);
  }

  reset() {
    this.judged.clear();
    this.flowing.clear();
    this.samples.fill(NEUTRAL);
  }
}

/** Samples near a PERFECT lie above this; neighbours pull it a little below 1. */
const GREAT = 0.92;
/** A gold move counts as soon as it was hit at all. */
const HIT = 0.25;

/** The moves of a finished round that threw out chrome: PERFECT ones, and gold ones that were hit. */
export function greatMoves<M extends Pick<Move, "timeMs" | "gold">>(
  moves: readonly M[],
  quality: Pick<DanceQuality, "at"> | null,
): M[] {
  if (!quality) return [];
  return moves.filter((m) => quality.at(m.timeMs) >= (m.gold ? HIT : GREAT));
}
