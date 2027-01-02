import { mirrorChoreo } from "./choreo";
import {
  angleDiff,
  ARM_KEYS,
  computeAngles,
  frameAt,
  isVisible,
  lerpAngle,
  LEG_KEYS,
} from "./pose";
import { roundAngles, roundLandmark, roundSkeleton, roundTo as round } from "./precision";
import { CHOREO_VERSION, ChoreographySchema } from "./schema";
import { fromLandmarks3d } from "./skeleton/fromLandmarks3d";
import type { Skeleton3D } from "./skeleton/types";
import type { Angles, Choreography, Frame, Landmark, Landmark3d, Move } from "./types";
import { SONG_PALETTES } from "@/theme";
import { t } from "./i18n";

/** Raw pose track from a video analysis (MediaPipe output, per-axis normalized landmarks). */
export interface PoseTrack {
  /** Source video width / height. Landmarks are normalized per axis (MediaPipe). */
  aspect: number;
  /**
   * Sorted by timeMs (video time). landmarks null = no person detected. `world` (Etappe 13c):
   * MediaPipe world landmarks of the same person, null if none; absent (or undefined, as zod
   * parses it) if the analysis recorded no world landmarks. Landmarks and angles of the
   * choreography come from the 2D landmarks; `world` only feeds the frames' `pose3d` (13d).
   * `fallback` (Etappe 8i-2): the time is the seek target, not a confirmed frame time
   * (diagnostics only).
   */
  samples: {
    timeMs: number;
    landmarks: Landmark[] | null;
    world?: Landmark3d[] | null | undefined;
    fallback?: true | undefined;
  }[];
}

export interface OneEuroParams {
  /** Cutoff frequency at rest in Hz; lower = smoother. Default 2. */
  minCutoff: number;
  /** Speed coefficient; higher = less lag on fast movement. Default 40 (coordinates in 0..1). */
  beta: number;
  /** Cutoff for the derivative in Hz. Default 1. */
  dCutoff: number;
}

/**
 * Tuned on real dance videos (Etappe 8g-3, `bun run tune-video`): lowest hold-out error over a
 * BTS dance practice and a TikTok dance. The former 1 / 10 cut off fast moves (worse than no
 * smoothing on the TikTok dance); see docs/choreography-format.md#video-import.
 */
export const DEFAULT_ONE_EURO: OneEuroParams = { minCutoff: 2, beta: 40, dCutoff: 1 };

/**
 * Where the video import puts the moves: "grid" every `beatsPerMove` beats, "holds" on the beat
 * with the stillest pose within each window of `beatsPerMove` beats (Etappe 8g-4c).
 */
export const MOVE_PLACEMENTS = ["grid", "holds"] as const;
export type MovePlacement = (typeof MOVE_PLACEMENTS)[number];
/**
 * Default since Etappe 8g-3: same hold-out error as "grid", but calmer target poses at the move
 * times (lower moveMotionDegPerS) and on the BTS video more usable moves.
 */
export const DEFAULT_MOVE_PLACEMENT: MovePlacement = "holds";

/**
 * Minimum distance between two moves: a playability limit that keeps the order strict and allows
 * one-beat spacing up to 200 BPM. Overlapping judging windows (±MOVE_WINDOW_MS) are fine, as the
 * scorer tracks the best deviation per move. Shared by the editor and the hold-point placement.
 */
export const MIN_MOVE_GAP_MS = 300;

/**
 * Longest gap the video import bridges (Etappe 8i-4), measured between two samples that see the
 * person (or the joint): up to two missed samples of the 50 ms analysis grid. Shorter gaps are
 * filled by linear interpolation before smoothing, and the One-Euro filter runs on through them;
 * longer ones restart the filters and break the coach (`LongGapStyle`). One value for all three
 * (it replaces the former 250 ms filter reset, which had no measurable effect in Etappe 8g-5).
 * Chosen with `bun run eval-video` on two dance videos, full and cut to a portrait crop: 100 and
 * 150 ms were never worse than no filling and separated own from other dances clearly better on
 * three of four; from 200 ms on the straight line guessed fast arm moves wrong (BTS: separation
 * 0.49 → 0.42 at 200 ms, 0.39 at 300 ms).
 */
export const SHORT_GAP_MS = 150;

/**
 * What the coach shows during a longer gap without the person (Etappe 8i-4). Before, `frameAt`
 * glided in a straight line from the last pose before the gap to the first one after it, through
 * poses the video never showed. "hold" is the default: compared side by side on a real 600 ms gap
 * it keeps the coach on screen, while "hide" drops it from the last frame before the gap and would
 * blink at every gap just over SHORT_GAP_MS; both score the same in `eval-video`.
 * - "hide": one frame in the middle of the gap with every landmark not visible; the coach draws
 *   nothing from the last pose before the gap until the first one after it.
 * - "hold": the last pose again, GAP_RETURN_MS before the first pose after the gap; the coach
 *   stands still and moves into the new pose within that time.
 * - "glide": no extra frame (the behaviour before 8i-4; evaluation bench only).
 * The extra frames carry `lowVisibility`, so no move lands in or at the edge of a gap.
 */
export const LONG_GAP_STYLES = ["hide", "hold", "glide"] as const;
export type LongGapStyle = (typeof LONG_GAP_STYLES)[number];
export const DEFAULT_LONG_GAP: LongGapStyle = "hold";

/**
 * Default spacing of stored frames, each with its 3D pose: about 15 per second. Before, 3D poses
 * were about 200 ms apart, over `frameAt`'s linear limit, so the coach eased to a stop at every
 * one of them and cut off fast hits.
 */
export const VIDEO_FRAME_INTERVAL_MS = 1000 / 15;

/** "hold" (LongGapStyle): time the coach takes from the held pose into the first one after it. */
const GAP_RETURN_MS = 100;
/** A move needs a frame at most this far away. */
const MOVE_FRAME_TOLERANCE_MS = 100;

/** Difficulty stored with a song (`song.difficulty`). */
export type SongDifficulty = 1 | 2 | 3;

/** How close the moves of an imported video are (options of `choreoFromPoseTrack`). */
export interface VideoMoveSpacing {
  beatsPerMove: number;
  minMoveGapMs: number;
}

/**
 * Per song difficulty: easy has few clear poses, hard many. The shortest gap keeps fast songs
 * playable, and medium stays at one move a second or fewer.
 */
const VIDEO_MOVE_SPACING: Record<SongDifficulty, VideoMoveSpacing> = {
  1: { beatsPerMove: 4, minMoveGapMs: 1500 },
  2: { beatsPerMove: 2, minMoveGapMs: 1000 },
  3: { beatsPerMove: 1, minMoveGapMs: 450 },
};

export const videoMoveSpacing = (difficulty: SongDifficulty): VideoMoveSpacing =>
  VIDEO_MOVE_SPACING[difficulty];

/** Below this change of every limb angle the dancer counts as standing still (degrees). */
const STILL_MAX_DEG = 10;

export interface VideoChoreoOptions {
  title: string;
  bpm: number;
  /** Time of any beat in the output timeline (after trimming). Default 0. */
  beatOffsetMs?: number;
  /** Video section to use; it is shifted so that startMs becomes 0. Default: whole track. */
  range?: { startMs: number; endMs: number };
  /**
   * Relabel left/right so the player mirrors the dancer (dancer facing the camera in an
   * unmirrored video). false for recordings that are already mirrored (selfie). Default true.
   */
  mirror?: boolean;
  /** Beats between two scored moves. Default 2. */
  beatsPerMove?: number;
  /**
   * Shortest time between two moves, in either placement. Default MIN_MOVE_GAP_MS for
   * "holds", none for "grid".
   */
  minMoveGapMs?: number;
  /**
   * Default DEFAULT_MOVE_PLACEMENT ("holds"). "grid": a move every `beatsPerMove` beats. "holds": windows of k beats, k =
   * `beatsPerMove` rounded to a whole number (at least 1); each window starts on a grid point
   * offset + n · k beats inside [0, duration], so there are as many windows as grid points with
   * step k beats. Per window the beat with the least pose motion, at least max(`minMoveGapMs`,
   * one beat, half a window) after the previous move; without a measurable beat the window's grid point if
   * usable. At most one move per window, about as many as the grid.
   */
  movePlacement?: MovePlacement;
  /** Target spacing of stored frames. Default VIDEO_FRAME_INTERVAL_MS. */
  frameIntervalMs?: number;
  /** [accent, secondary]. Default: first song palette. */
  colors?: [string, string];
  filter?: Partial<OneEuroParams>;
  /**
   * Gaps up to this are filled (`fillShortGaps`) and the filter runs on; longer ones reset it and
   * break the coach (`longGap`). Default SHORT_GAP_MS.
   */
  maxGapMs?: number;
  /** Coach during gaps longer than `maxGapMs`. Default DEFAULT_LONG_GAP. */
  longGap?: LongGapStyle;
  /** Timestamp for createdAt/updatedAt. Default Date.now(). */
  now?: number;
}

/** Arm/leg angles a frame needs at a move time so the move can be scored meaningfully. */
const MIN_LIMB_ANGLES = 4;
const TORSO = [11, 12, 23, 24];

/** One-Euro filter (Casiez et al. 2012) for a single scalar signal; time in ms. */
export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private t = 0;

  constructor(private readonly p: OneEuroParams = DEFAULT_ONE_EURO) {}

  reset() {
    this.x = null;
    this.dx = 0;
  }

  filter(value: number, timeMs: number): number {
    if (this.x === null) {
      this.x = value;
      this.dx = 0;
      this.t = timeMs;
      return value;
    }
    if (timeMs <= this.t) return this.x;
    const dt = (timeMs - this.t) / 1000;
    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.p.dCutoff) * (rawDx - this.dx);
    const cutoff = this.p.minCutoff + this.p.beta * Math.abs(this.dx);
    this.x += alpha(cutoff) * (value - this.x);
    this.t = timeMs;
    return this.x;
  }
}

/**
 * Converts per-axis normalized landmarks of a `aspect` (width / height) image into the square
 * choreography space: the longer image side maps to 0..1, the shorter one is centered.
 * s = max(aspect, 1); x' = 0.5 + (x - 0.5) * aspect / s; y' = 0.5 + (y - 0.5) / s.
 * Angles are unchanged: computeAngles(toSquare(lm, a)) equals computeAngles(lm, { aspect: a }).
 */
export function toSquareSpace(lm: Landmark[], aspect: number): Landmark[] {
  const s = Math.max(aspect, 1);
  return lm.map((p) => {
    const x = 0.5 + ((p[0] - 0.5) * aspect) / s;
    const y = 0.5 + (p[1] - 0.5) / s;
    return p.length > 2 ? ([x, y, p[2] as number] as Landmark) : ([x, y] as Landmark);
  });
}

type Sample = PoseTrack["samples"][number];

/** A point whose first `dims` entries are coordinates, optionally followed by its visibility. */
type Point = readonly number[];

/** Same rule as `isVisible`: visibility (entry `dims`, default 1) of at least 0.5. */
const visibleAt = (pt: Point, dims: number) => (pt.length > dims ? pt[dims]! : 1) >= 0.5;

/** `pt` with its first coordinates replaced by `coords`; visibility and the rest stay. */
const withCoords = <P extends Point>(pt: P, coords: number[]): P =>
  [...coords, ...pt.slice(coords.length)] as unknown as P;

/**
 * Causal One-Euro filtering of one point list (2D landmarks or world landmarks) over time:
 * one filter per point and coordinate. A missing list resets all filters; invisible points are
 * passed through and reset their filter; gaps longer than maxGapMs restart it as well.
 */
function pointFilter(dims: number, p: OneEuroParams, maxGapMs: number) {
  const filters = new Map<number, { f: OneEuroFilter[]; last: number }>();
  return <P extends Point>(points: readonly P[] | null | undefined, timeMs: number): P[] | null => {
    if (!points) {
      filters.clear();
      return null;
    }
    // Points absent from this sample are a gap as well.
    for (const i of filters.keys()) if (i >= points.length) filters.delete(i);
    return points.map((pt, i) => {
      if (!visibleAt(pt, dims)) {
        filters.delete(i);
        return pt;
      }
      let f = filters.get(i);
      if (!f || timeMs - f.last > maxGapMs) {
        f = { f: Array.from({ length: dims }, () => new OneEuroFilter(p)), last: timeMs };
        filters.set(i, f);
      }
      f.last = timeMs;
      return withCoords(
        pt,
        f.f.map((fd, d) => fd.filter(pt[d]!, timeMs)),
      );
    });
  };
}

/** `a` and `b` mixed with weight `u` on b in the first `dims` entries; visibility the lower one. */
function lerpPoint<P extends Point>(a: P, b: P, u: number, dims: number): P {
  const coords = Array.from({ length: dims }, (_, d) => a[d]! + (b[d]! - a[d]!) * u);
  const vis = Math.min(a.length > dims ? a[dims]! : 1, b.length > dims ? b[dims]! : 1);
  return [...coords, vis] as unknown as P;
}

/** Person-level fill: the samples between `a` and `b` (indices) get their interpolated pose. */
function fillPerson(out: Sample[], a: Sample, b: Sample, from: number, to: number) {
  const al = a.landmarks!,
    bl = b.landmarks!;
  for (let m = from; m < to; m++) {
    const s = out[m]!;
    const u = (s.timeMs - a.timeMs) / (b.timeMs - a.timeMs);
    const landmarks = al.map((p, i) => lerpPoint(p, bl[i] ?? p, u, 2));
    if (s.world === undefined) {
      out[m] = { ...s, landmarks };
      continue;
    }
    const aw = a.world,
      bw = b.world;
    const world = aw && bw ? aw.map((p, i) => lerpPoint(p, bw[i] ?? p, u, 3)) : null;
    out[m] = { ...s, landmarks, world };
  }
}

/**
 * Fills gaps up to `maxGapMs` (time between the two samples that see the person or the joint):
 * 1. samples without a person between two with one get the linear mix of both (world landmarks
 *    as well, if both have them);
 * 2. a landmark below visibility 0.5 between two samples where it is visible gets the linear mix
 *    of those two, with the lower visibility (world point alike).
 * Longer gaps stay as they are. Pure; samples must be sorted by time.
 */
export function fillShortGaps(samples: Sample[], maxGapMs = SHORT_GAP_MS): Sample[] {
  const out = samples.slice();
  let prev = -1;
  samples.forEach((s, k) => {
    if (!s.landmarks) return;
    const a = samples[prev];
    if (a && k - prev > 1 && s.timeMs - a.timeMs <= maxGapMs) fillPerson(out, a, s, prev + 1, k);
    prev = k;
  });
  // Joint gaps: copy a sample's lists before changing a point in them.
  const own = new Set<number>();
  const edit = (m: number) => {
    const s = out[m]!;
    if (!own.has(m)) {
      own.add(m);
      out[m] = {
        ...s,
        landmarks: s.landmarks!.slice(),
        ...(s.world ? { world: s.world.slice() } : {}),
      };
    }
    return out[m]!;
  };
  const points = Math.max(0, ...out.map((s) => s.landmarks?.length ?? 0));
  for (let i = 0; i < points; i++) {
    let last = -1;
    for (let k = 0; k < out.length; k++) {
      const p = out[k]!.landmarks?.[i];
      if (!p) {
        last = -1; // no person (a long gap): never bridge across it
        continue;
      }
      if (!visibleAt(p, 2)) continue;
      const a = out[last];
      const b = out[k]!;
      if (a && k - last > 1 && b.timeMs - a.timeMs <= maxGapMs) {
        for (let m = last + 1; m < k; m++) {
          const u = (out[m]!.timeMs - a.timeMs) / (b.timeMs - a.timeMs);
          const s = edit(m);
          s.landmarks![i] = lerpPoint(a.landmarks![i]!, p, u, 2);
          const aw = a.world?.[i],
            bw = b.world?.[i];
          if (s.world && aw && bw && visibleAt(aw, 3) && visibleAt(bw, 3))
            s.world[i] = lerpPoint(aw, bw, u, 3);
        }
      }
      last = k;
    }
  }
  return out;
}

/** Mean of a forward and a backward pass; invisible points and points without partner stay. */
function averagePasses<P extends Point>(
  fwd: P[] | null,
  bwd: readonly P[] | null | undefined,
  dims: number,
): P[] | null {
  if (!fwd || !bwd) return fwd;
  return fwd.map((pt, i) => {
    const q = bwd[i];
    if (!q || !visibleAt(pt, dims)) return pt;
    return withCoords(
      pt,
      Array.from({ length: dims }, (_, d) => (pt[d]! + q[d]!) / 2),
    );
  });
}

/** One causal One-Euro pass over 2D landmarks and world landmarks; time must increase. */
function onePass(samples: Sample[], p: OneEuroParams, maxGapMs: number): Sample[] {
  const flat = pointFilter(2, p, maxGapMs);
  const world = pointFilter(3, p, maxGapMs);
  return samples.map((s) => {
    const landmarks = flat(s.landmarks, s.timeMs);
    // A sample without world landmarks is a gap for the world filters.
    const w = world(s.world, s.timeMs);
    return s.world === undefined
      ? { timeMs: s.timeMs, landmarks }
      : { timeMs: s.timeMs, landmarks, world: w };
  });
}

/**
 * Smooths every landmark coordinate with a One-Euro filter, run forward and backward and
 * averaged: the analysis is offline, and the zero-phase result has no lag that would shift the
 * reference poses off the beat. Points with visibility < 0.5 never feed a filter: they are
 * passed through unchanged (still marked not visible), and the filter of that landmark restarts
 * on its next visible sample, as it does after null samples and gaps longer than maxGapMs.
 * World landmarks (x, y, z) are smoothed the same way with the same parameters; samples without
 * `world` stay without.
 */
export function smoothTrack(
  samples: Sample[],
  params: Partial<OneEuroParams> = {},
  maxGapMs = SHORT_GAP_MS,
): Sample[] {
  const p = { ...DEFAULT_ONE_EURO, ...params };
  const fwd = onePass(samples, p, maxGapMs);
  const reversed = samples.map((s) => ({ ...s, timeMs: -s.timeMs })).reverse();
  const bwd = onePass(reversed, p, maxGapMs).reverse();
  return fwd.map((s, k) => {
    const back = bwd[k];
    const landmarks = averagePasses(s.landmarks, back?.landmarks, 2);
    if (s.world === undefined) return { timeMs: s.timeMs, landmarks };
    return { timeMs: s.timeMs, landmarks, world: averagePasses(s.world, back?.world, 3) };
  });
}

function roundFrame(timeMs: number, lm: Landmark[], angles: Angles): Frame {
  const frame: Frame = {
    timeMs: round(timeMs, 1),
    landmarks: lm.map(roundLandmark),
    angles: roundAngles(angles),
  };
  if (!TORSO.every((i) => isVisible(lm[i]))) frame.lowVisibility = true;
  return frame;
}

const limbAngleCount = (a: Angles) => [...ARM_KEYS, ...LEG_KEYS].filter((k) => a[k] != null).length;

/** Whether a frame is a reliable reference pose: torso visible and enough limb angles. */
export const isUsablePose = (f: Frame) =>
  !f.lowVisibility && limbAngleCount(f.angles) >= MIN_LIMB_ANGLES;

/**
 * Whether the target pose at `t` is reliable, with the same lookup the scorer uses (`frameAt`):
 * the interpolated angles need enough limb angles, and no frame it is interpolated from may be
 * marked `lowVisibility` (the interpolated frame drops that flag).
 */
export function poseUsableAt(frames: Frame[], t: number): boolean {
  const f = frameAt(frames, t);
  if (!f) return false;
  // The frames `frameAt` interpolates between, or the edge frame it returns.
  const i = frames.findIndex((x) => x.timeMs > t);
  const used =
    i < 0 ? [frames[frames.length - 1]] : i === 0 ? [frames[0]] : [frames[i - 1], frames[i]];
  if (used.some((x) => x?.lowVisibility)) return false;
  return limbAngleCount(f.angles) >= MIN_LIMB_ANGLES;
}

/**
 * Suggests gold moves: the moves with the largest change of target angles against the previous
 * move (sum of |angleDiff|), spread over the song by a minimum index spacing. Returns copies of
 * all moves with `gold` set (existing flags are replaced).
 */
export function suggestGoldMoves(moves: Move[], frames: Frame[]): Move[] {
  const n = moves.length;
  const count = Math.min(n, Math.max(2, Math.min(4, Math.round(n / 8))));
  const angles = moves.map((m) => frameAt(frames, m.timeMs)?.angles ?? {});
  const score = angles.map((a, i) => {
    const prev = angles[i - 1];
    if (!prev) return 0;
    let s = 0;
    for (const [k, v] of Object.entries(a) as [keyof Angles, number][]) {
      const pv = prev[k];
      if (pv != null) s += Math.abs(angleDiff(v, pv));
    }
    return s;
  });
  const order = score.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i);
  const spacing = Math.max(1, Math.floor(n / (2 * count)));
  const picked: number[] = [];
  for (const { i } of order) {
    if (picked.length >= count) break;
    if (picked.every((j) => Math.abs(i - j) >= spacing)) picked.push(i);
  }
  // Spacing could not be met everywhere: fill up with the next best moves.
  for (const { i } of order) {
    if (picked.length >= count) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return moves.map((m, i) => ({ ...m, gold: picked.includes(i) }));
}

/** Grid points offset + n · step in [0, durationMs]: the candidate move times. */
function beatSlots(offset: number, step: number, durationMs: number): number[] {
  const out: number[] = [];
  for (let n = Math.ceil(-offset / step); offset + n * step <= durationMs; n++) {
    out.push(offset + n * step);
  }
  return out;
}

/** Drops times closer than `gapMs` to the previous kept one. */
function spaced(times: number[], gapMs: number): number[] {
  const out: number[] = [];
  for (const t of times) if (!out.length || t - out.at(-1)! >= gapMs - 1e-6) out.push(t);
  return out;
}

/**
 * Pose motion around `t` in degrees per second: mean |angle change| of the arm and leg angles
 * between `frameAt(t - w)` and `frameAt(t + w)`, divided by 2w. Only angles present on both sides
 * count; null if fewer than MIN_LIMB_ANGLES do, or if t ± w leaves the frames (`frameAt` would
 * clamp and the change would cover less than 2w). Low values mean a held, readable pose.
 */
export function poseMotionAt(frames: Frame[], t: number, w: number): number | null {
  const first = frames[0],
    last = frames[frames.length - 1];
  if (!first || !last || t - w < first.timeMs || t + w > last.timeMs) return null;
  const a = frameAt(frames, t - w);
  const b = frameAt(frames, t + w);
  if (!a || !b || !(w > 0)) return null;
  let sum = 0,
    n = 0;
  for (const k of [...ARM_KEYS, ...LEG_KEYS]) {
    const x = a.angles[k],
      y = b.angles[k];
    if (x == null || y == null) continue;
    sum += Math.abs(angleDiff(y, x));
    n++;
  }
  return n >= MIN_LIMB_ANGLES ? sum / n / ((2 * w) / 1000) : null;
}

/**
 * Hold-point placement (see VideoChoreoOptions.movePlacement): beats are grouped into windows of
 * `beatsPerWindow` beats; window n starts at grid point offset + n · beatsPerWindow beats, and
 * only windows starting inside [0, durationMs] count (the same points as beatSlots with that
 * step). Per window the usable beat with the least motion wins (ties: the earlier one), skipping
 * beats closer than max(`minMoveGapMs`, one beat, half a window) to the previous move. If no beat of a window is
 * measurable (e.g. at the track edges), its grid point is taken when usable and spaced.
 */
function holdTimes(
  frames: Frame[],
  offset: number,
  beatMs: number,
  beatsPerWindow: number,
  durationMs: number,
  usable: (t: number) => boolean,
  minMoveGapMs: number,
): number[] {
  const w = beatMs / 4;
  const minGap = Math.max(minMoveGapMs, beatMs, (beatMs * beatsPerWindow) / 2);
  const out: number[] = [];
  let window: number | null = null;
  let best: { t: number; motion: number } | null = null;
  let fallback: number | null = null;
  const flush = () => {
    const t = best ? best.t : fallback;
    if (t !== null) out.push(t);
    best = null;
    fallback = null;
  };
  // First window whose grid point lies at or after 0; m is the global beat index.
  const firstWindow = Math.ceil(-offset / (beatMs * beatsPerWindow));
  const firstBeat = Math.max(firstWindow * beatsPerWindow, Math.ceil(-offset / beatMs));
  for (let m = firstBeat; offset + m * beatMs <= durationMs; m++) {
    const t = offset + m * beatMs;
    const win = Math.floor(m / beatsPerWindow);
    if (win !== window) {
      flush();
      window = win;
    }
    const prev = out[out.length - 1];
    // Small tolerance: beats exactly one beat apart must not fail on rounding.
    if (prev !== undefined && t - prev < minGap - 1e-6) continue;
    if (!usable(t)) continue;
    if (m === win * beatsPerWindow) fallback = t;
    const motion = poseMotionAt(frames, t, w);
    if (motion === null) continue;
    if (!best || motion < best.motion) best = { t, motion };
  }
  flush();
  return out;
}

/**
 * Drops moves the player would spend standing still: no limb angle leaves the previous kept
 * move's pose by more than STILL_MAX_DEG in any frame up to this move. A pose that returns after
 * real movement stays. Keeps all moves if fewer than two would remain.
 */
export function dropStillMoves(times: number[], frames: Frame[]): number[] {
  const limbs = [...ARM_KEYS, ...LEG_KEYS];
  const out: number[] = [];
  for (const t of times) {
    const prev = out[out.length - 1];
    const from = prev === undefined ? null : (frameAt(frames, prev)?.angles ?? null);
    const moved = (a: Angles | undefined) => {
      if (!a || !from) return true;
      const shared = limbs.filter((k) => a[k] != null && from[k] != null);
      return (
        shared.length < MIN_LIMB_ANGLES ||
        shared.some((k) => Math.abs(angleDiff(a[k]!, from[k]!)) > STILL_MAX_DEG)
      );
    };
    if (
      prev === undefined ||
      moved(frameAt(frames, t)?.angles) ||
      frames.some((f) => f.timeMs > prev && f.timeMs < t && moved(f.angles))
    ) {
      out.push(t);
    }
  }
  return out.length < 2 ? times : out;
}

/**
 * Adds the gap frames of `style` (see LongGapStyle) between consecutive samples with a person
 * that are more than `maxGapMs` apart. `frames` and `skeletons` stay parallel and sorted.
 */
function breakLongGaps(
  frames: Frame[],
  skeletons: (Skeleton3D | null)[],
  smoothed: Sample[],
  maxGapMs: number,
  style: LongGapStyle,
) {
  if (style === "glide") return;
  const extra: { frame: Frame; sk: Skeleton3D | null }[] = [];
  for (let k = 1; k < smoothed.length; k++) {
    const ta = smoothed[k - 1]!.timeMs,
      tb = smoothed[k]!.timeMs;
    if (tb - ta <= maxGapMs) continue;
    // The frame the coach shows last before the gap.
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.timeMs > ta) i--;
    const before = frames[i];
    if (!before || before.timeMs > ta) continue;
    if (style === "hide") {
      extra.push({
        frame: {
          timeMs: round((ta + tb) / 2, 1),
          landmarks: before.landmarks.map((p) => [p[0], p[1], 0] as Landmark),
          angles: {},
          lowVisibility: true,
        },
        sk: null,
      });
    } else {
      extra.push({
        frame: {
          ...before,
          timeMs: round(Math.max(ta, tb - GAP_RETURN_MS), 1),
          lowVisibility: true,
        },
        sk: skeletons[i] ?? null,
      });
    }
  }
  if (!extra.length) return;
  const all = frames
    .map((frame, i) => ({ frame, sk: skeletons[i] ?? null }))
    .concat(extra)
    .sort((a, b) => a.frame.timeMs - b.frame.timeMs);
  frames.splice(0, frames.length, ...all.map((x) => x.frame));
  skeletons.splice(0, skeletons.length, ...all.map((x) => x.sk));
}

/** Builds a choreography from a raw video pose track. Throws (German message) if unusable. */
export function choreoFromPoseTrack(track: PoseTrack, opts: VideoChoreoOptions): Choreography {
  const interval = opts.frameIntervalMs ?? VIDEO_FRAME_INTERVAL_MS;
  const beatsPerMove = opts.beatsPerMove ?? 2;
  const offset = opts.beatOffsetMs ?? 0;
  const start = opts.range?.startMs ?? 0;
  const end = opts.range?.endMs ?? Infinity;
  const [accent, secondary] = opts.colors ?? [SONG_PALETTES[0].accent, SONG_PALETTES[0].secondary];
  if (!(interval > 0 && opts.bpm > 0 && beatsPerMove > 0) || !Number.isFinite(offset)) {
    throw new Error(t("songs.video.build.failed"));
  }

  // 1. Trim and shift.
  const trimmed = track.samples
    .filter((s) => s.timeMs >= start && s.timeMs <= end)
    .map((s) => ({ ...s, timeMs: s.timeMs - start }));
  const last = trimmed[trimmed.length - 1];
  const durationMs = Number.isFinite(end) ? end - start : (last?.timeMs ?? 0);

  // 1b. Fill short gaps, 2. smooth, 5. downsample: per slot the nearest sample with a person.
  const maxGapMs = opts.maxGapMs ?? SHORT_GAP_MS;
  const smoothed = smoothTrack(fillShortGaps(trimmed, maxGapMs), opts.filter, maxGapMs).filter(
    (s): s is Sample & { landmarks: Landmark[] } => s.landmarks !== null,
  );
  const frames: Frame[] = [];
  const skeletons: (Skeleton3D | null)[] = [];
  let j = 0;
  let lastIdx = -1;
  for (let slot = 0; slot <= durationMs; slot += interval) {
    while (j + 1 < smoothed.length && smoothed[j + 1]!.timeMs <= slot) j++;
    let best = -1;
    for (const k of [j, j + 1]) {
      const s = smoothed[k];
      if (!s || Math.abs(s.timeMs - slot) > interval / 2) continue;
      if (best < 0 || Math.abs(s.timeMs - slot) < Math.abs(smoothed[best]!.timeMs - slot)) best = k;
    }
    if (best < 0 || best === lastIdx) continue;
    lastIdx = best;
    const s = smoothed[best]!;
    // 3. Angles from the source landmarks with the source aspect; landmarks stored square.
    const angles = computeAngles(s.landmarks, { aspect: track.aspect });
    const frame = roundFrame(s.timeMs, toSquareSpace(s.landmarks, track.aspect), angles);
    // 3b. Candidate 3D pose from the world landmarks of the same sample (format v2); 2D stays
    // the source of landmarks and angles. fromLandmarks3d expects MediaPipe world points as they
    // are. Attached after the phase shift, parallel to `frames` until then.
    const sk = s.world ? roundSkeleton(fromLandmarks3d(s.world)) : null;
    skeletons.push(sk && Object.keys(sk.bones).length > 0 ? sk : null);
    frames.push(frame);
  }
  if (frames.length < 2) throw new Error(t("songs.video.build.tooFewDetections"));
  // 5b. Break the coach at the long gaps that remain (see LongGapStyle).
  breakLongGaps(frames, skeletons, smoothed, maxGapMs, opts.longGap ?? DEFAULT_LONG_GAP);

  // 6. Moves on the beat grid where the reference pose is reliable.
  const step = (60000 / opts.bpm) * beatsPerMove;
  const nearest = (t: number) => {
    const f = frames.reduce((a, b) => (Math.abs(b.timeMs - t) < Math.abs(a.timeMs - t) ? b : a));
    return Math.abs(f.timeMs - t) <= MOVE_FRAME_TOLERANCE_MS ? f : null;
  };
  // The nearest frame must be a reliable pose, and so must the scorer's lookup (`frameAt`), which
  // may interpolate towards a gap frame.
  const usable = (t: number) => {
    const f = nearest(t);
    return f !== null && isUsablePose(f) && poseUsableAt(frames, t);
  };
  const beatMs = 60000 / opts.bpm;
  const times =
    (opts.movePlacement ?? DEFAULT_MOVE_PLACEMENT) === "holds"
      ? holdTimes(
          frames,
          offset,
          beatMs,
          Math.max(1, Math.round(beatsPerMove)),
          durationMs,
          usable,
          opts.minMoveGapMs ?? MIN_MOVE_GAP_MS,
        )
      : spaced(beatSlots(offset, step, durationMs).filter(usable), opts.minMoveGapMs ?? 0);
  const moves: Move[] = dropStillMoves(times, frames).map((t) => ({
    timeMs: t,
    label: "Move",
    iconId: "video",
    gold: false,
  }));
  if (moves.length < 2) throw new Error(t("songs.video.build.tooFewMoves"));

  // Beat phase goes into choreo.offsetMs (play time = audio − offsetMs): beat pulse and sync
  // test expect moves on k · beat. Times shift back by the phase, the audio alignment stays.
  const phase = round(((offset % beatMs) + beatMs) % beatMs, 1);
  const shifted = frames
    .map((f, i): Frame => {
      const sk = skeletons[i];
      return { ...f, timeMs: round(f.timeMs - phase, 1), ...(sk && { pose3d: sk }) };
    })
    .filter((f) => f.timeMs >= 0);
  const shiftedMoves = moves.map((m) => ({ ...m, timeMs: Math.max(0, m.timeMs - phase) }));

  const now = opts.now ?? Date.now();
  const choreo: Choreography = {
    version: CHOREO_VERSION,
    id: crypto.randomUUID(),
    title: opts.title,
    bpm: opts.bpm,
    offsetMs: phase,
    accentColor: accent,
    secondaryColor: secondary,
    frames: shifted,
    // 7. Gold moves (mirroring does not change angle distances).
    moves: suggestGoldMoves(shiftedMoves, shifted),
    createdAt: now,
    updatedAt: now,
  };
  // 4. Stored choreos live in mirror space.
  return ChoreographySchema.parse(opts.mirror === false ? choreo : mirrorChoreo(choreo));
}

/** Quality figures of a video import, for tuning on real videos (dev diagnostics, script). */
export interface TrackMetrics {
  /** Samples in the range. */
  samples: number;
  /** Samples with a detected person / samples (0..1). */
  detectionRatio: number;
  /** Samples whose frame no frame callback confirmed (`fallback`, Etappe 8i-2). */
  fallbackSamples: number;
  /**
   * Mean |second difference| of the joint angles over consecutive samples, in degrees per
   * sample. Real movement is smooth and contributes little; detection noise dominates. Raw
   * and after `smoothTrack` with the given filter. null without three usable samples in a row.
   */
  jitterRawDeg: number | null;
  jitterSmoothDeg: number | null;
  /**
   * Hold-out error in degrees: every second sample is left out, the rest is smoothed, and the
   * left-out raw angles are predicted by interpolating their neighbours. The raw noise adds about
   * the same to every filter setting, so the setting closest to the true movement scores lowest;
   * too little smoothing keeps the noise, too much cuts off real movement. Needs no ground truth.
   * null without a predictable sample.
   */
  holdoutDeg: number | null;
  /** Grid points where a move could sit. */
  moveSlots: number;
  /** Moves the choreography got (0 if the build failed). */
  moves: number;
  /** moves / moveSlots (0..1). */
  usableMoveRatio: number;
  /**
   * Mean pose motion at the moves in degrees per second (`poseMotionAt` with a quarter beat on
   * each side, on the built choreography). Lower = moves sit on clearer, held poses. null if the
   * build failed or no move was measurable.
   */
  moveMotionDegPerS: number | null;
  /** German message if `choreoFromPoseTrack` refused the track, else null. */
  error: string | null;
}

const JITTER_KEYS = [...ARM_KEYS, ...LEG_KEYS, "torsoLean"] as const;

/** See TrackMetrics.jitterRawDeg; triples with a gap over maxGapMs or a null sample are skipped. */
function angleJitter(samples: Sample[], aspect: number, maxGapMs: number): number | null {
  let sum = 0,
    n = 0;
  let prev: { timeMs: number; angles: Angles }[] = [];
  for (const s of samples) {
    if (!s.landmarks) {
      prev = [];
      continue;
    }
    const cur = { timeMs: s.timeMs, angles: computeAngles(s.landmarks, { aspect }) };
    const last = prev[prev.length - 1];
    if (last && cur.timeMs - last.timeMs > maxGapMs) prev = [];
    const [a, b] = prev.length >= 2 ? prev.slice(-2) : [];
    if (a && b) {
      for (const k of JITTER_KEYS) {
        const x = a.angles[k],
          y = b.angles[k],
          z = cur.angles[k];
        if (x == null || y == null || z == null) continue;
        sum += Math.abs(angleDiff(z, y) - angleDiff(y, x));
        n++;
      }
    }
    prev.push(cur);
    if (prev.length > 2) prev.shift();
  }
  return n ? sum / n : null;
}

/** See TrackMetrics.holdoutDeg. */
function holdoutError(
  samples: Sample[],
  aspect: number,
  filter: Partial<OneEuroParams> | undefined,
  maxGapMs: number,
): number | null {
  const kept = samples.filter((_, i) => i % 2 === 0);
  // Twice the sample spacing: the gap limit must not split the thinned track.
  const smoothed = smoothTrack(kept, filter, maxGapMs * 2);
  let sum = 0,
    n = 0;
  for (let i = 1; i < samples.length - 1; i += 2) {
    const s = samples[i]!;
    const prev = smoothed[(i - 1) / 2],
      next = smoothed[(i + 1) / 2];
    if (!s.landmarks || !prev?.landmarks || !next?.landmarks) continue;
    if (next.timeMs - prev.timeMs > maxGapMs * 2) continue;
    const u = (s.timeMs - prev.timeMs) / (next.timeMs - prev.timeMs);
    const a = computeAngles(prev.landmarks, { aspect });
    const b = computeAngles(next.landmarks, { aspect });
    const raw = computeAngles(s.landmarks, { aspect });
    for (const k of JITTER_KEYS) {
      const x = a[k],
        y = b[k],
        r = raw[k];
      if (x == null || y == null || r == null) continue;
      sum += Math.abs(angleDiff(lerpAngle(x, y, u), r));
      n++;
    }
  }
  return n ? sum / n : null;
}

/**
 * Measures a video import with the same options `choreoFromPoseTrack` gets: detection rate,
 * angle jitter before and after smoothing, the share of grid points that got a move and the pose
 * motion at the moves.
 */
export function trackMetrics(track: PoseTrack, opts: VideoChoreoOptions): TrackMetrics {
  const start = opts.range?.startMs ?? 0;
  const end = opts.range?.endMs ?? Infinity;
  const maxGapMs = opts.maxGapMs ?? SHORT_GAP_MS;
  const trimmed = track.samples
    .filter((s) => s.timeMs >= start && s.timeMs <= end)
    // `world` is not needed here: all metrics are measured on the 2D landmarks.
    .map((s) => ({ timeMs: s.timeMs - start, landmarks: s.landmarks, fallback: s.fallback }));
  const detected = trimmed.filter((s) => s.landmarks !== null).length;
  const durationMs = Number.isFinite(end)
    ? end - start
    : (trimmed[trimmed.length - 1]?.timeMs ?? 0);
  const step = (60000 / opts.bpm) * (opts.beatsPerMove ?? 2);
  const moveSlots =
    step > 0 && Number.isFinite(step)
      ? beatSlots(opts.beatOffsetMs ?? 0, step, durationMs).length
      : 0;

  let moves = 0;
  let moveMotionDegPerS: number | null = null;
  let error: string | null = null;
  try {
    const choreo = choreoFromPoseTrack(track, opts);
    moves = choreo.moves.length;
    const w = 60000 / choreo.bpm / 4;
    const motions = choreo.moves
      .map((m) => poseMotionAt(choreo.frames, m.timeMs, w))
      .filter((v): v is number => v !== null);
    if (motions.length) moveMotionDegPerS = motions.reduce((a, b) => a + b, 0) / motions.length;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return {
    samples: trimmed.length,
    detectionRatio: trimmed.length ? detected / trimmed.length : 0,
    fallbackSamples: trimmed.filter((s) => s.fallback).length,
    jitterRawDeg: angleJitter(trimmed, track.aspect, maxGapMs),
    jitterSmoothDeg: angleJitter(
      smoothTrack(trimmed, opts.filter, maxGapMs),
      track.aspect,
      maxGapMs,
    ),
    holdoutDeg: holdoutError(trimmed, track.aspect, opts.filter, maxGapMs),
    moveSlots,
    moves,
    usableMoveRatio: moveSlots ? moves / moveSlots : 0,
    moveMotionDegPerS,
    error,
  };
}
