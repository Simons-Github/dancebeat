/**
 * Splits a choreography into practice sections of one 8-count each and marks repeated ones.
 * Computed on demand, nothing is stored (docs/plans/etappe-18.md, 18c). Pure logic.
 */
import { angleDiff } from "../angle";
import { frameAt } from "../pose";
import { angleDeviation } from "../scoring";
import type { AngleKey, Angles, Choreography, Frame } from "../types";

export interface LessonSection {
  index: number;
  startMs: number;
  endMs: number;
  /** Indices into `choreo.moves`. */
  moves: number[];
  /** Same number = same movement repeated. */
  group: number;
  /** Index of the first section of the group; absent on that first one. */
  repeatOf?: number;
  /** 0..1, from angular speed and the number of limbs moving. */
  difficulty: number;
}

export const SECTION_BEATS = 8;
export const SAMPLES_PER_BEAT = 4;
/** A rest or remainder shorter than this joins its neighbour. */
export const MIN_SECTION_BEATS = 4;
/** Mean angle deviation in degrees up to which two sections are the same movement. */
export const REPEAT_THRESHOLD_DEG = 10;
/**
 * Share of the best matching samples that count. The last beats of an 8-count already lead into
 * the next one, which differs between otherwise equal repeats.
 */
export const KEEP_SHARE = 0.75;
/** Share of the samples that both sections must make comparable. */
export const MIN_COMPARABLE = 0.5;
/** Another phrase phase must beat the bar-aligned one by this score (0..1) to be chosen. */
export const PHASE_MARGIN = 0.1;
/** Mean angular speed (deg/s, over limbs) that counts as the hardest. */
export const FULL_SPEED_DEG_S = 150;
/** A limb whose faster joint exceeds this speed is moving. */
export const LIMB_MOVING_DEG_S = 45;
/** Share of the speed in the difficulty; the rest is the number of limbs. */
const SPEED_WEIGHT = 0.7;

const LIMBS: readonly (readonly AngleKey[])[] = [
  ["leftShoulder", "leftElbow"],
  ["rightShoulder", "rightElbow"],
  ["leftHip", "leftKnee"],
  ["rightHip", "rightKnee"],
];

/**
 * Angles at `beats * SAMPLES_PER_BEAT` points from `startMs`. Outside the frames nothing is
 * known: the sample is empty.
 */
export function sampleSection(
  frames: Frame[],
  startMs: number,
  beats: number,
  beatMs: number,
): Angles[] {
  const first = frames[0]?.timeMs ?? Infinity;
  const last = frames.at(-1)?.timeMs ?? -Infinity;
  return Array.from({ length: Math.round(beats * SAMPLES_PER_BEAT) }, (_, i) => {
    const t = startMs + (i * beatMs) / SAMPLES_PER_BEAT;
    // 1 ms slack: frame times are rounded to whole ms.
    return t < first - 1 || t > last + 1 ? {} : (frameAt(frames, t)?.angles ?? {});
  });
}

/**
 * Mean deviation in degrees at equal beat positions, over the closest KEEP_SHARE of the samples;
 * null if too little is comparable.
 */
export function sectionDistance(a: readonly Angles[], b: readonly Angles[]): number | null {
  const deviations: number[] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d = angleDeviation(a[i]!, b[i]!);
    if (d != null) deviations.push(d);
  }
  const count = deviations.length;
  if (!count || count < Math.max(a.length, b.length) * MIN_COMPARABLE) return null;
  const kept = Math.ceil(count * KEEP_SHARE);
  deviations.sort((x, y) => x - y);
  let sum = 0;
  for (let i = 0; i < kept; i++) sum += deviations[i]!;
  return sum / kept;
}

/**
 * How well 8-counts starting at `anchor` (beat) repeat each other: mean closeness of every window
 * to its nearest other one, on one sample per beat.
 */
function phaseScore(perBeat: readonly Angles[], anchor: number, threshold: number): number {
  const windows: Angles[][] = [];
  for (let s = anchor; s + SECTION_BEATS <= perBeat.length; s += SECTION_BEATS)
    windows.push(perBeat.slice(s, s + SECTION_BEATS));
  if (windows.length < 2) return 0;
  const best = windows.map(() => 0);
  for (let i = 0; i < windows.length; i++)
    for (let j = i + 1; j < windows.length; j++) {
      const d = sectionDistance(windows[i]!, windows[j]!);
      if (d == null) continue;
      const closeness = Math.max(0, 1 - d / threshold);
      best[i] = Math.max(best[i]!, closeness);
      best[j] = Math.max(best[j]!, closeness);
    }
  return best.reduce((s, x) => s + x, 0) / windows.length;
}

/**
 * Beat on which the first 8-count starts. Default: the bar (4 beats of the grid) of the first
 * move. The grid does not say where a bar or phrase begins (video imports), so any of the 8 beats
 * up to the first move wins if the dance repeats clearly better from there.
 */
function chooseAnchor(
  frames: Frame[],
  firstBeat: number,
  endBeat: number,
  beatMs: number,
  threshold: number,
): number {
  const bar = firstBeat - (((firstBeat % 4) + 4) % 4);
  const perBeat = Array.from(
    { length: Math.max(0, endBeat) },
    (_, k) => sampleSection(frames, k * beatMs, 1 / SAMPLES_PER_BEAT, beatMs)[0]!,
  );
  let anchor = bar;
  let toBeat = phaseScore(perBeat, bar, threshold) + PHASE_MARGIN;
  for (let shift = 0; shift < SECTION_BEATS; shift++) {
    const candidate = firstBeat - shift;
    if (candidate < 0 || candidate === bar) continue;
    const score = phaseScore(perBeat, candidate, threshold);
    if (score > toBeat) {
      anchor = candidate;
      toBeat = score;
    }
  }
  return anchor;
}

function difficultyOf(samples: readonly Angles[], beatMs: number): number {
  const stepS = beatMs / SAMPLES_PER_BEAT / 1000;
  let speedSum = 0,
    speedCount = 0,
    moving = 0,
    known = 0;
  for (const limb of LIMBS) {
    const speeds = limb.map((key) => {
      let sum = 0,
        n = 0;
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1]![key];
        const b = samples[i]![key];
        if (a == null || b == null) continue;
        sum += Math.abs(angleDiff(b, a)) / stepS;
        n++;
      }
      return n ? sum / n : null;
    });
    const seen = speeds.filter((s) => s != null);
    if (!seen.length) continue;
    known++;
    speedSum += seen.reduce((s, x) => s + x, 0);
    speedCount += seen.length;
    if (Math.max(...seen) >= LIMB_MOVING_DEG_S) moving++;
  }
  if (!known) return 0;
  const speed = Math.min(1, speedSum / speedCount / FULL_SPEED_DEG_S);
  return SPEED_WEIGHT * speed + (1 - SPEED_WEIGHT) * (moving / known);
}

export function lessonSections(
  choreo: Pick<Choreography, "frames" | "moves" | "bpm">,
  threshold: number = REPEAT_THRESHOLD_DEG,
): LessonSection[] {
  const { frames, moves, bpm } = choreo;
  if (!moves.length || !(bpm > 0)) return [];
  const beatMs = 60_000 / bpm;
  // A move a little before a beat (rounded times) belongs to that beat.
  const beatOf = (ms: number) => Math.floor(ms / beatMs + 0.1);
  const firstBeat = beatOf(moves[0]!.timeMs);
  const lastBeat = beatOf(moves.at(-1)!.timeMs);
  const frameEnd = frames.at(-1)?.timeMs ?? 0;
  const endBeat = Math.max(lastBeat + 1, Math.floor(frameEnd / beatMs) + 1);
  const anchor = chooseAnchor(frames, firstBeat, endBeat, beatMs, threshold);

  // 8-counts up to the last move; one without moves joins the one before.
  // `core` is the 8-count that is compared; merged rests and remainders do not change it.
  const blocks: { core: number; start: number; end: number; moves: number[] }[] = [];
  let next = 0;
  for (let start = anchor; start <= lastBeat; start += SECTION_BEATS) {
    const end = start + SECTION_BEATS;
    const own: number[] = [];
    while (next < moves.length && beatOf(moves[next]!.timeMs) < end) own.push(next++);
    const previous = blocks.at(-1);
    if (!own.length && previous) previous.end = end;
    else blocks.push({ core: start, start, end, moves: own });
  }

  // The dance ends with its frames, at the earliest one beat after the last move.
  const danceEnd = Math.max(moves.at(-1)!.timeMs + beatMs, frameEnd);
  const lengthOfLast = () => Math.min(blocks.at(-1)!.end, danceEnd / beatMs) - blocks.at(-1)!.start;
  // Short remainder at the end, or too little of the first 8-count left after the first move.
  if (blocks.length > 1 && lengthOfLast() < MIN_SECTION_BEATS) {
    const tail = blocks.pop()!;
    const previous = blocks.at(-1)!;
    previous.end = tail.end;
    previous.moves.push(...tail.moves);
  }
  if (blocks.length > 1 && blocks[0]!.end - firstBeat < MIN_SECTION_BEATS) {
    const head = blocks.shift()!;
    blocks[0]!.start = head.start;
    blocks[0]!.moves.unshift(...head.moves);
  }

  const groups: { first: number; samples: Angles[] }[] = [];
  return blocks.map((block, index) => {
    const startMs = block.start * beatMs;
    const endMs = Math.min(block.end * beatMs, danceEnd);
    const samples = sampleSection(frames, block.core * beatMs, SECTION_BEATS, beatMs);
    let group = -1,
      nearest = threshold;
    groups.forEach((g, i) => {
      const d = sectionDistance(g.samples, samples);
      if (d != null && d <= nearest) {
        group = i;
        nearest = d;
      }
    });
    const section: LessonSection = {
      index,
      startMs,
      endMs,
      moves: block.moves,
      group: group < 0 ? groups.length : group,
      difficulty: difficultyOf(
        sampleSection(frames, startMs, (endMs - startMs) / beatMs, beatMs),
        beatMs,
      ),
    };
    if (group < 0) groups.push({ first: index, samples });
    else section.repeatOf = groups[group]!.first;
    return section;
  });
}
