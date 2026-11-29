/**
 * Metrics of the scoring benchmark (Etappe 16a): AUC "matching pair against negative" per run,
 * averaged over runs, with a bootstrap over choreography classes. Scores are similarities (higher
 * = better match); a method that cannot judge a pair gets the lowest score.
 */
import { seededRandom } from "../../src/lib/random.ts";

export interface ScoredRow {
  /** Run of the split, e.g. "0-3" (dancer fold - choreography fold). */
  run: string;
  cls: string;
  positive: boolean;
  score: number;
}

/** Similarity of a deviation in degrees; not judgeable ranks worst. */
export const similarity = (deviation: number | null) =>
  deviation == null ? -Infinity : -deviation;

/** Rows sorted by score, ready for repeated weighted AUCs. */
export const byScore = (rows: readonly ScoredRow[]) =>
  [...rows].sort((a, b) => (a.score < b.score ? -1 : a.score > b.score ? 1 : 0));

/**
 * Area under the ROC curve of rows sorted with `byScore`: the chance that a positive scores above
 * a negative, ties counting half. `weight` repeats classes (bootstrap). Null without both kinds.
 */
export function aucSorted(
  sorted: readonly ScoredRow[],
  weight: (row: ScoredRow) => number = () => 1,
): number | null {
  let below = 0;
  let positives = 0;
  let won = 0;
  for (let i = 0; i < sorted.length;) {
    const score = sorted[i]!.score;
    let pos = 0;
    let neg = 0;
    for (; i < sorted.length && sorted[i]!.score === score; i++) {
      const row = sorted[i]!;
      if (row.positive) pos += weight(row);
      else neg += weight(row);
    }
    won += pos * (below + neg / 2);
    below += neg;
    positives += pos;
  }
  return positives && below ? won / (positives * below) : null;
}

export const auc = (rows: readonly ScoredRow[]) => aucSorted(byScore(rows));

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function runsOf(rows: readonly ScoredRow[]) {
  const map = new Map<string, ScoredRow[]>();
  for (const r of rows) {
    const list = map.get(r.run);
    if (list) list.push(r);
    else map.set(r.run, [r]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([run, list]) => ({ run, rows: byScore(list) }));
}

export interface Estimate {
  value: number;
  /** 95 % percentile interval of the bootstrap. */
  low: number;
  high: number;
}

export interface Comparison {
  /** Mean AUC over runs per method. */
  methods: Record<string, Estimate>;
  /** Mean AUC per dancer fold (first part of the run id) per method. */
  folds: Record<string, Record<string, number>>;
  /** `a - b` for every requested pair of methods, on the same bootstrap samples. */
  differences: Record<string, Estimate>;
}

const percentile = (sorted: readonly number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]!;

/**
 * Compares methods scored on the same pairs. Each bootstrap sample draws the classes with
 * replacement once and applies it to every method and run, so differences are paired.
 */
export function compare(
  methods: Record<string, readonly ScoredRow[]>,
  differences: readonly (readonly [string, string])[],
  opts: { iterations: number; seed: number },
): Comparison {
  const names = Object.keys(methods);
  const runs = Object.fromEntries(names.map((n) => [n, runsOf(methods[n]!)]));
  const classes = [...new Set(names.flatMap((n) => methods[n]!.map((r) => r.cls)))].sort();
  const meanAuc = (name: string, weight?: (row: ScoredRow) => number) =>
    mean(runs[name]!.flatMap((r) => aucSorted(r.rows, weight) ?? []));

  const random = seededRandom(opts.seed);
  const samples = Object.fromEntries(names.map((n) => [n, [] as number[]]));
  for (let k = 0; k < opts.iterations; k++) {
    const drawn = new Map<string, number>();
    for (let i = 0; i < classes.length; i++) {
      const cls = classes[Math.floor(random() * classes.length)]!;
      drawn.set(cls, (drawn.get(cls) ?? 0) + 1);
    }
    for (const n of names) samples[n]!.push(meanAuc(n, (row) => drawn.get(row.cls) ?? 0));
  }
  const estimate = (value: number, values: number[]): Estimate => {
    const s = values.filter(Number.isFinite).sort((a, b) => a - b);
    return { value, low: percentile(s, 0.025), high: percentile(s, 0.975) };
  };

  const folds: Comparison["folds"] = {};
  for (const n of names) {
    const per = new Map<string, number[]>();
    for (const r of runs[n]!) {
      const fold = r.run.split("-")[0]!;
      const v = aucSorted(r.rows);
      if (v != null) per.set(fold, [...(per.get(fold) ?? []), v]);
    }
    folds[n] = Object.fromEntries([...per.entries()].map(([f, v]) => [f, mean(v)]));
  }

  return {
    methods: Object.fromEntries(names.map((n) => [n, estimate(meanAuc(n), samples[n]!)])),
    folds,
    differences: Object.fromEntries(
      differences.map(([a, b]) => [
        `${a}-${b}`,
        estimate(
          meanAuc(a) - meanAuc(b),
          samples[a]!.map((v, i) => v - samples[b]![i]!),
        ),
      ]),
    ),
  };
}
