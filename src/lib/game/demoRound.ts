import { audioTimeMs } from "../audio/clock";
import { effectivePlaybackRate } from "../audio/rate";
import { danceOf, loopOf } from "../sculpture/dance";
import type { Move, Song } from "../types";
import type { SimOptions } from "./simulatedPlayer";

/** Length of the danced part, and of the music before it (room for the title and its cuts). */
export const DEMO_ROUND_MS = 32_000;
export const DEMO_LEAD_MS = 5_000;
/** Poses kept around the danced part, so that the coach moves before and after it. */
const AROUND_MS = 4_000;
/** Good, but human: mostly PERFECT with some weaker moves, about what a practised player gets. */
export const DEMO_PLAYER: SimOptions = { noiseDeg: 24, missRate: 0.05 };

/** Where the gold move stands in the round: late enough to look forward to it. */
const GOLD_AT = 0.6;

/** Start of the round: the livelier part of the menu, moved so far that a gold move is in it. */
function roundStart(moves: readonly Move[], livelyMs: number): number {
  const first = moves[0]!.timeMs;
  const last = moves.at(-1)!.timeMs;
  const latest = Math.max(first, last - DEMO_ROUND_MS);
  const within = (t: number) => Math.min(latest, Math.max(first, t));
  const from = within(livelyMs);
  const golds = moves.filter((m) => m.gold).map((m) => m.timeMs);
  if (!golds.length || golds.some((g) => g >= from && g <= from + DEMO_ROUND_MS)) return from;
  const near = golds.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
  return within(near - GOLD_AT * DEMO_ROUND_MS);
}

/**
 * The song cut down to the round that plays by itself ("Watch demo"): about half a minute around
 * its liveliest part, with a gold move if the song has one. Only for playing, never stored.
 */
export function demoRound(song: Song, latencyMs = 0): Song {
  const { moves, frames } = song.choreo;
  if (!moves.length) return song;
  const dance = danceOf(song.choreo);
  const from = roundStart(moves, dance ? loopOf(dance).firstMs : moves[0]!.timeMs);
  const round = moves.filter((m) => m.timeMs >= from && m.timeMs <= from + DEMO_ROUND_MS);
  const start = round[0]!.timeMs - DEMO_LEAD_MS;
  const end = round.at(-1)!.timeMs + AROUND_MS;
  const audioMs = audioTimeMs(start, {
    latencyMs,
    syncOffsetMs: song.syncOffsetMs,
    choreoOffsetMs: song.choreo.offsetMs,
    rate: effectivePlaybackRate(song),
  });
  return {
    ...song,
    startOffsetMs: Math.max(0, audioMs),
    choreo: {
      ...song.choreo,
      moves: round,
      // A new array: prepared dances are remembered by it (danceOf).
      frames: frames.filter((f) => f.timeMs >= start - AROUND_MS && f.timeMs <= end),
    },
  };
}
