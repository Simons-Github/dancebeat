import type { Move } from "../types";

/**
 * Camera cuts like in a live video (pure logic). While the player has to copy the moves the camera
 * stays in front; it cuts only before the dance, right after a gold move that was hit, and in the
 * replay.
 */
export type CutShot = "top" | "low" | "close" | "side" | "face" | "gold";

export interface Cut {
  fromMs: number;
  toMs: number;
  /** `front`: the calm view of the screen itself. */
  shot: CutShot | "front";
}

/** Beats per shot come in groups of four; a shorter shot could not be read. */
const BAR = 4;
const MIN_SHOT_MS = 1400;
const INTRO: readonly CutShot[] = ["top", "low", "close", "side"];
const INTRO_MAX = 5;
/** The camera is back in front this long before the first move. */
const READY_MS = 2600;
/**
 * After a gold move: length of the cut, and how long before the next move it is over. The next move
 * often follows within a second, so this shot is nearly from the front: the coach stays readable.
 */
const GOLD = { lengthMs: 1500, minMs: 400, beforeNextMs: 200 };
const SHOW: readonly Cut["shot"][] = [
  "top",
  "front",
  "close",
  "low",
  "front",
  "side",
  "face",
  "low",
];

/** One bar, or as many as a shot needs to be readable. */
function barMs(bpm: number) {
  const bar = (60_000 / bpm) * BAR;
  return bar * Math.ceil(MIN_SHOT_MS / bar);
}

/** From the start of the music to the front view before the first move, cut on the beat. */
export function introCuts(startMs: number, firstMs: number, bpm: number): Cut[] {
  const bar = barMs(bpm);
  // Counted back from the first move, which is on the beat.
  const beat = 60_000 / bpm;
  const end = firstMs - Math.ceil(READY_MS / beat) * beat;
  const room = end - startMs;
  if (room < MIN_SHOT_MS) return [];
  const count = Math.max(1, Math.min(INTRO_MAX, Math.round(room / bar)));
  const length = Math.max(1, Math.round(room / count / bar)) * bar;
  const cuts: Cut[] = [];
  let to = end;
  for (let i = count - 1; i >= 0 && to > startMs; i--) {
    const fromMs = i === 0 ? startMs : Math.max(startMs, to - length);
    cuts.unshift({ fromMs, toMs: to, shot: "top" });
    to = fromMs;
  }
  return cuts.map((c, i) => ({ ...c, shot: INTRO[i % INTRO.length]! }));
}

/** After a gold move judged at `nowMs`; null if the next move comes too soon. */
export function goldCut(nowMs: number, moves: readonly Pick<Move, "timeMs">[]): Cut | null {
  const next = moves.find((m) => m.timeMs > nowMs)?.timeMs ?? Infinity;
  const toMs = Math.min(nowMs + GOLD.lengthMs, next - GOLD.beforeNextMs);
  return toMs - nowMs < GOLD.minMs ? null : { fromMs: nowMs, toMs, shot: "gold" };
}

/** The whole song as a live video: a new shot every one or two bars, from below at gold moves. */
export function showCuts(
  startMs: number,
  endMs: number,
  moves: readonly Pick<Move, "timeMs" | "gold">[],
  bpm: number,
): Cut[] {
  const bar = barMs(bpm);
  const anchor = moves[0]?.timeMs ?? startMs;
  const gold = moves.filter((m) => m.gold).map((m) => m.timeMs);
  const cuts: Cut[] = [];
  let bars = Math.floor((startMs - anchor) / bar);
  for (let i = 0; anchor + bars * bar < endMs; i++) {
    // Long and short shots in turn: even ones would feel like a slide show.
    const length = i % 3 === 0 ? 2 : 1;
    const fromMs = Math.max(startMs, anchor + bars * bar);
    const toMs = Math.min(endMs, anchor + (bars + length) * bar);
    bars += length;
    let shot = SHOW[i % SHOW.length]!;
    if (gold.some((g) => g >= fromMs - 200 && g < toMs - 300)) shot = "low";
    const last = cuts.at(-1);
    if (last?.shot === shot) shot = shot === "front" ? "close" : "front";
    if (toMs > fromMs) cuts.push({ fromMs, toMs, shot });
  }
  return cuts;
}

export function cutAt(cuts: readonly Cut[], timeMs: number): Cut | null {
  return cuts.find((c) => timeMs >= c.fromMs && timeMs < c.toMs) ?? null;
}
