import type { GameResult } from "../types";
import type { Dance } from "../sculpture/dance";
import type { DanceQuality } from "../sculpture/quality";
import type { DanceSection } from "../sculpture/section";
import type { RunRecording } from "./recording";

/** What the sculpture of a round is made from. */
export interface DancedSong {
  songId: string;
  dance: Dance;
  quality: DanceQuality;
  section: DanceSection;
}

/**
 * Small in-memory hand-over between screens (not persisted; highscore and stars are stored in the
 * song by `recordResult` in results.ts before the result is handed over):
 * - the final result for /result/$songId,
 * - the recorded movement of that round for /replay/$songId (never stored),
 * - how well each moment was danced, for the sculpture on the result screen (never stored),
 * - whether the setup may start the game on its own. After "Abbrechen" in the countdown the
 *   setup would otherwise send the player straight back into the game; auto-start stays off for
 *   that song until the next manual "Los geht's".
 */
let lastResult: GameResult | null = null;
let lastRun: RunRecording | null = null;
let lastDance: DancedSong | null = null;
const autoStartOff = new Set<string>();

export function setLastResult(r: GameResult) {
  lastResult = r;
}

export function getLastResult(songId: string): GameResult | null {
  return lastResult?.songId === songId ? lastResult : null;
}

export function setLastRun(r: RunRecording | null) {
  lastRun = r;
}

export function getLastRun(songId: string): RunRecording | null {
  return lastRun?.songId === songId ? lastRun : null;
}

export function setLastDance(d: DancedSong | null) {
  lastDance = d;
}

export function getLastDance(songId: string): DancedSong | null {
  return lastDance?.songId === songId ? lastDance : null;
}

export function disarmAutoStart(songId: string) {
  autoStartOff.add(songId);
}

export function rearmAutoStart(songId: string) {
  autoStartOff.delete(songId);
}

export function isAutoStartArmed(songId: string) {
  return !autoStartOff.has(songId);
}

export function resetSessionForTests() {
  lastResult = null;
  lastRun = null;
  lastDance = null;
  autoStartOff.clear();
}
