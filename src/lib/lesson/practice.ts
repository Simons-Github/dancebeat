import type { Difficulty } from "../difficulty";
import { analyzeRun, type PlayerSample, type SectionFeedback } from "../feedback/analyze";
import { MOVE_WINDOW_MS, Scorer } from "../scorer";
import type { AngleKey, Choreography } from "../types";
import type { LessonSection } from "./sections";

/** Slowest first. */
export const PRACTICE_SPEEDS = [0.5, 0.75, 1] as const;
export type PracticeSpeed = (typeof PRACTICE_SPEEDS)[number];
/** Beats of run-up before a section, so that the first move is not missed. */
export const RUN_UP_BEATS = 4;
/** From this ratio on a section counts as learned (the fourth star). */
export const LEARNED_RATIO = 0.65;

export interface PracticeRange {
  startMs: number;
  endMs: number;
}

/** Where a pass begins and ends, including run-up and the last move's scoring window. */
export function passRange(range: PracticeRange, bpm: number) {
  return {
    fromMs: range.startMs - (RUN_UP_BEATS * 60_000) / bpm,
    toMs: range.endMs + MOVE_WINDOW_MS,
  };
}

export interface PassResult {
  /** 0..1 like the stars; null when the player was not visible enough to judge. */
  ratio: number | null;
  /** Joint that differed the most from the coach, if anything stood out. */
  focus: AngleKey | null;
}

/** Judges one pass over `section` with the game's own scoring. */
export function ratePass(
  choreo: Choreography,
  section: PracticeRange,
  samples: readonly PlayerSample[],
  difficulty: Difficulty,
): PassResult {
  const moves = choreo.moves.filter((m) => m.timeMs >= section.startMs && m.timeMs < section.endMs);
  const fb: SectionFeedback | undefined = analyzeRun(choreo.frames, [section], samples).sections[0];
  if (!moves.length || fb?.status !== "ok") return { ratio: null, focus: null };
  const scorer = new Scorer({ ...choreo, moves }, difficulty, {
    movementCheck: true,
    sequence: true,
  });
  for (const s of samples) scorer.sample(s.timeMs, s.angles);
  scorer.sample(section.endMs + 2 * MOVE_WINDOW_MS + 1, null);
  return { ratio: scorer.snapshot().ratio, focus: fb.focus[0] ?? null };
}

/** Letters for the groups of repeated sections: A, B, … Z, A1, … */
export const groupLetter = (section: Pick<LessonSection, "group">) => {
  const n = section.group;
  return String.fromCharCode(65 + (n % 26)) + (n >= 26 ? Math.floor(n / 26) : "");
};
