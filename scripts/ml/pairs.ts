/**
 * Splits and pair list of the scoring benchmark (Etappe 16a). Pure logic and seeded: the same
 * clips always give the same list.
 *
 * A run is one dancer fold × one choreography fold. Test: the held-out dancer of each genre plays
 * a held-out choreography against the reference of a training dancer. Validation: the two training
 * dancers on the validation choreographies. Training (Etappe 16b) uses neither.
 */
import { randomFromString } from "../../src/lib/random.ts";
import { MOVE_WINDOW_MS } from "../../src/lib/scorer.ts";
import { beatMs, type Clip } from "./clips.ts";

/** The window a sequence method (B1, model) sees: [t − PAST, t + FUTURE] in reference time. */
export const WINDOW_PAST_MS = 750;
export const WINDOW_FUTURE_MS = MOVE_WINDOW_MS;
/** Sample spacing in reference time, as the game feeds the scorer. */
export const SAMPLE_MS = 100;

export const DANCER_FOLDS = 3;
export const CH_FOLDS = 5;
export const CHS_PER_FOLD = 2;

export const WINDOW_SAMPLES = (WINDOW_PAST_MS + WINDOW_FUTURE_MS) / SAMPLE_MS + 1;

/** Sample times of the window of a move at reference time `t`. */
export const windowTimes = (t: number) =>
  Array.from({ length: WINDOW_SAMPLES }, (_, i) => t - WINDOW_PAST_MS + i * SAMPLE_MS);

/** "otherCh" is the main negative; "mirror" is a diagnostic only. */
export const PAIR_TYPES = ["pos", "otherCh", "shift", "freestyle", "mirror"] as const;
export type PairType = (typeof PAIR_TYPES)[number];

export interface Pair {
  split: "test" | "val";
  dancerFold: number;
  chFold: number;
  /** Class of the reference ("HO-01"), the unit of the bootstrap. */
  cls: string;
  type: PairType;
  ref: string;
  player: string;
  /** Beat of the reference clip the window is judged at. */
  beat: number;
  /** Added to the reference time before it is scaled to the player's tempo, in reference ms. */
  offsetMs: number;
  /** Start of the 100 ms sampling grid inside the ±250 ms window, in [0, 100). */
  phaseMs: number;
  mirror: boolean;
}

/** Player clip time for reference time `t`: both clips keep their beats on top of each other. */
export const playerTime = (ref: Clip, player: Clip, offsetMs: number, t: number) =>
  ((t + offsetMs) * ref.bpm) / player.bpm;

export interface ChSplit {
  test: string[];
  val: string[];
  train: string[];
}

/**
 * Choreography split of one genre in fold `fold`: the choreographies in a seeded order per genre,
 * two for test, the next two for validation, the rest for training. Every choreography is tested
 * in exactly one fold.
 */
export function chSplit(genre: string, chs: readonly string[], fold: number): ChSplit {
  const order = [...chs].sort();
  const random = randomFromString(`ch-order:${genre}`);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const take = (from: number) =>
    Array.from({ length: CHS_PER_FOLD }, (_, i) => order[(from + i) % order.length]!);
  const test = take(fold * CHS_PER_FOLD);
  const val = take((fold + 1) * CHS_PER_FOLD);
  const train = order.filter((c) => !test.includes(c) && !val.includes(c));
  return { test, val, train };
}

/** Dancers and basic-dance choreographies of each genre, sorted. */
export function genreIndex(clips: readonly Clip[]) {
  const map = new Map<string, { dancers: Set<string>; chs: Set<string> }>();
  for (const c of clips) {
    if (c.situation !== "BM") continue;
    const g = map.get(c.genre) ?? { dancers: new Set<string>(), chs: new Set<string>() };
    g.dancers.add(c.dancer);
    g.chs.add(c.ch);
    map.set(c.genre, g);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([genre, g]) => {
      if (g.dancers.size !== DANCER_FOLDS)
        throw new Error(`${genre}: ${g.dancers.size} Tänzer statt ${DANCER_FOLDS}`);
      return { genre, dancers: [...g.dancers].sort(), chs: [...g.chs].sort() };
    });
}

/**
 * Whether the whole window of reference beat `beat`, moved by up to ±`marginMs`, lies inside both
 * clips. All pair types share one margin, so every method and type sees the same windows.
 */
export function windowFits(
  ref: Clip,
  player: Clip,
  beat: number,
  offsetMs: number,
  marginMs: number,
): boolean {
  const t = beat * beatMs(ref);
  const from = t - WINDOW_PAST_MS;
  const to = t + WINDOW_FUTURE_MS;
  return (
    from >= 0 &&
    to <= ref.durationMs &&
    playerTime(ref, player, offsetMs - marginMs, from) >= 0 &&
    playerTime(ref, player, offsetMs + marginMs, to) <= player.durationMs
  );
}

/**
 * Training clips of a run (Etappe 16b reads them from here, so the split has one source): the
 * basic dances of each genre's two training dancers on the training choreographies, plus all their
 * freestyle clips. Never a clip of the held-out dancer or of a test or validation choreography.
 */
export function trainClips(clips: readonly Clip[], dancerFold: number, chFold: number): Clip[] {
  return genreIndex(clips).flatMap(({ genre, dancers, chs }) => {
    const held = dancers[dancerFold]!;
    const { train } = chSplit(genre, chs, chFold);
    return clips.filter(
      (c) =>
        c.genre === genre &&
        c.dancer !== held &&
        dancers.includes(c.dancer) &&
        (c.situation === "FM" || train.includes(c.ch)),
    );
  });
}

/**
 * A window of a clip laid on a target tempo: it ends 250 ms after beat `beat` of the clip and is
 * sampled every 100 ms of a song with `bpm`. A reference window has the clip's own tempo.
 */
export interface WindowRef {
  clip: string;
  /** Beat of the clip; half beats are the shifted negatives. */
  beat: number;
  bpm: number;
  /** Left and right swapped (mirrored negative of Etappe 16b-v2). */
  mirror?: true;
}

export interface TrainRow {
  /** Class of the reference ("HO-01"). */
  cls: string;
  ref: WindowRef;
  pos: WindowRef;
  /** Same player dancer, other training choreography. */
  otherCh: WindowRef;
  /** The positive half a beat early or late. */
  shift: WindowRef;
  /** Any beat of one of the player dancer's freestyle clips. */
  freestyle: WindowRef | null;
}

/**
 * Training rows of a run (Etappe 16b), only from `trainClips` and by the rules of the test pairs:
 * a training dancer plays against every clip of the other training dancer of the same class.
 * Mirrored pairs are not trained.
 */
export function trainRows(clips: readonly Clip[], dancerFold: number, chFold: number): TrainRow[] {
  const train = trainClips(
    [...clips].sort((a, b) => a.name.localeCompare(b.name)),
    dancerFold,
    chFold,
  );
  return rowsFor(train, `train:${dancerFold}:${chFold}`);
}

/**
 * Training rows of a set of clips, all of them training data: every basic clip plays against every
 * clip of another dancer of the same class. Seeded per player clip with `seed`.
 */
export function rowsFor(train: readonly Clip[], seed: string): TrainRow[] {
  const basic = train.filter((c) => c.situation === "BM");
  const out: TrainRow[] = [];
  for (const player of basic) {
    const random = randomFromString(`${seed}:${player.name}`);
    const mine = basic.filter((c) => c.genre === player.genre && c.dancer === player.dancer);
    const wrong = mine.filter((c) => c.ch !== player.ch);
    const freestyle = train.filter((c) => c.situation === "FM" && c.dancer === player.dancer);
    const refs = basic.filter(
      (c) => c.genre === player.genre && c.ch === player.ch && c.dancer !== player.dancer,
    );
    for (const ref of refs) {
      if (!wrong.length) continue;
      const other = pick(wrong, random);
      const half = beatMs(ref) / 2;
      for (let beat = 0; beat * beatMs(ref) <= ref.durationMs; beat++) {
        if (!windowFits(ref, player, beat, 0, half) || !windowFits(ref, other, beat, 0, half))
          continue;
        const window = (clip: Clip, at: number): WindowRef => ({
          clip: clip.name,
          beat: at,
          bpm: ref.bpm,
        });
        let free: WindowRef | null = null;
        if (freestyle.length) {
          const clip = pick(freestyle, random);
          const beats: number[] = [];
          for (let k = 0; k * beatMs(clip) <= clip.durationMs; k++)
            if (windowFits(ref, clip, beat, (k - beat) * beatMs(ref), 0)) beats.push(k);
          if (beats.length) free = window(clip, pick(beats, random));
        }
        out.push({
          cls: `${player.genre}-${player.ch}`,
          ref: window(ref, beat),
          pos: window(player, beat),
          otherCh: window(other, beat),
          shift: window(player, beat + (random() < 0.5 ? -0.5 : 0.5)),
          freestyle: free,
        });
      }
    }
  }
  return out;
}

/**
 * Pairs of genres no model of the fold has seen (Etappe 16b-v2): for every basic clip as player
 * and every other dancer of its genre, one drawn reference clip of the same class; per valid beat
 * the pair types of `buildPairs`. The other choreography is any other one of the same player
 * dancer. `dancerFold` is the position of the genre in the sorted list, `chFold` is 0. Used for
 * both the leave-one-genre-out validation and the new test, so they measure the same thing.
 */
export function unseenPairs(clips: readonly Clip[], split: Pair["split"]): Pair[] {
  const sorted = [...clips].sort((a, b) => a.name.localeCompare(b.name));
  const genres = [...new Set(sorted.map((c) => c.genre))].sort();
  const out: Pair[] = [];
  genres.forEach((genre, dancerFold) => {
    const mine = sorted.filter((c) => c.genre === genre);
    const basic = mine.filter((c) => c.situation === "BM");
    const dancers = [...new Set(basic.map((c) => c.dancer))].sort();
    for (const player of basic) {
      const freestyle = mine.filter((c) => c.situation === "FM" && c.dancer === player.dancer);
      const wrong = basic.filter((c) => c.dancer === player.dancer && c.ch !== player.ch);
      for (const dancer of dancers) {
        if (dancer === player.dancer || !wrong.length) continue;
        const refs = basic.filter((c) => c.dancer === dancer && c.ch === player.ch);
        if (!refs.length) continue;
        const random = randomFromString(`unseen:${player.name}:${dancer}`);
        const ref = pick(refs, random);
        const other = pick(wrong, random);
        const half = beatMs(ref) / 2;
        for (let beat = 0; beat * beatMs(ref) <= ref.durationMs; beat++) {
          if (!windowFits(ref, player, beat, 0, half) || !windowFits(ref, other, beat, 0, half))
            continue;
          const base = {
            split,
            dancerFold,
            chFold: 0,
            cls: `${genre}-${player.ch}`,
            ref: ref.name,
            player: player.name,
            beat,
            offsetMs: 0,
            phaseMs: Math.floor(random() * SAMPLE_MS),
            mirror: false,
          };
          out.push({ ...base, type: "pos" });
          out.push({ ...base, type: "otherCh", player: other.name });
          out.push({ ...base, type: "shift", offsetMs: random() < 0.5 ? -half : half });
          out.push({ ...base, type: "mirror", mirror: true });
          if (!freestyle.length) continue;
          const free = pick(freestyle, random);
          const offsets: number[] = [];
          for (let k = 0; k * beatMs(free) <= free.durationMs; k++) {
            const offsetMs = (k - beat) * beatMs(ref);
            if (windowFits(ref, free, beat, offsetMs, 0)) offsets.push(offsetMs);
          }
          if (offsets.length)
            out.push({
              ...base,
              type: "freestyle",
              player: free.name,
              offsetMs: pick(offsets, random),
            });
        }
      }
    }
  });
  return out;
}

const pick = <T>(list: readonly T[], random: () => number): T =>
  list[Math.floor(random() * list.length)]!;

/**
 * Test and validation pairs of all runs. Per player clip and reference dancer one reference clip
 * is drawn; every valid beat of that clip pair gives one positive and one negative of each type
 * (validation without freestyle, which belongs to training for those dancers).
 */
export function buildPairs(clips: readonly Clip[]): Pair[] {
  const sorted = [...clips].sort((a, b) => a.name.localeCompare(b.name));
  const by = new Map<string, Clip[]>();
  for (const c of sorted) {
    const key = c.situation === "BM" ? `${c.genre}-${c.dancer}-${c.ch}` : `FM-${c.dancer}`;
    by.set(key, [...(by.get(key) ?? []), c]);
  }
  const out: Pair[] = [];

  for (let dancerFold = 0; dancerFold < DANCER_FOLDS; dancerFold++) {
    for (let chFold = 0; chFold < CH_FOLDS; chFold++) {
      for (const { genre, dancers, chs } of genreIndex(sorted)) {
        const held = dancers[dancerFold]!;
        const others = dancers.filter((d) => d !== held);
        const split = chSplit(genre, chs, chFold);
        const cells = [
          { name: "test" as const, chs: split.test, players: [held], refs: others },
          { name: "val" as const, chs: split.val, players: others, refs: others },
        ];
        for (const cell of cells) {
          for (const ch of cell.chs) {
            for (const playerDancer of cell.players) {
              for (const refDancer of cell.refs) {
                if (refDancer === playerDancer) continue;
                for (const player of by.get(`${genre}-${playerDancer}-${ch}`) ?? []) {
                  const random = randomFromString(
                    `${dancerFold}:${chFold}:${player.name}:${refDancer}`,
                  );
                  const refs = by.get(`${genre}-${refDancer}-${ch}`) ?? [];
                  const wrong = cell.chs
                    .filter((c) => c !== ch)
                    .flatMap((c) => by.get(`${genre}-${playerDancer}-${c}`) ?? []);
                  if (!refs.length || !wrong.length) continue;
                  const ref = pick(refs, random);
                  const other = pick(wrong, random);
                  const half = beatMs(ref) / 2;
                  const freestyle =
                    cell.name === "test" ? (by.get(`FM-${playerDancer}`) ?? []) : [];
                  for (let beat = 0; beat * beatMs(ref) <= ref.durationMs; beat++) {
                    if (
                      !windowFits(ref, player, beat, 0, half) ||
                      !windowFits(ref, other, beat, 0, half)
                    )
                      continue;
                    const base = {
                      split: cell.name,
                      dancerFold,
                      chFold,
                      cls: `${genre}-${ch}`,
                      ref: ref.name,
                      player: player.name,
                      beat,
                      offsetMs: 0,
                      phaseMs: Math.floor(random() * SAMPLE_MS),
                      mirror: false,
                    };
                    out.push({ ...base, type: "pos" });
                    out.push({ ...base, type: "otherCh", player: other.name });
                    out.push({ ...base, type: "shift", offsetMs: random() < 0.5 ? -half : half });
                    out.push({ ...base, type: "mirror", mirror: true });
                    if (!freestyle.length) continue;
                    const free = pick(freestyle, random);
                    // Any beat of the freestyle clip, laid on the reference beat.
                    const offsets: number[] = [];
                    for (let k = 0; k * beatMs(free) <= free.durationMs; k++) {
                      const offsetMs = (k - beat) * beatMs(ref);
                      if (windowFits(ref, free, beat, offsetMs, 0)) offsets.push(offsetMs);
                    }
                    if (offsets.length)
                      out.push({
                        ...base,
                        type: "freestyle",
                        player: free.name,
                        offsetMs: pick(offsets, random),
                      });
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return out;
}
