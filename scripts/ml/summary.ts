/**
 * Comparison table of the scoring benchmark: AUC of every method against each kind of negative
 * pair, and the go criteria of Etappe 16. Pure logic, shared by `ml-bench` and `ml-report`.
 */
import { compare, type Comparison, type ScoredRow } from "./metrics.ts";
import type { Pair, PairType } from "./pairs.ts";

export const BOOTSTRAP_SEED = 16;

export const NEGATIVES: readonly { type: PairType; label: string }[] = [
  { type: "otherCh", label: "andere Choreografie (Hauptmetrik)" },
  { type: "shift", label: "½ Beat versetzt" },
  { type: "freestyle", label: "Freestyle" },
  { type: "mirror", label: "gespiegelt (Diagnose)" },
];

/** One score per pair, or one such column per model of a method (their AUCs are averaged). */
export type MethodScores = readonly number[] | readonly (readonly number[])[];

const columnsOf = (scores: MethodScores) =>
  Array.isArray(scores[0]) ? (scores as number[][]) : [scores as number[]];

/**
 * `scores[method][i]` is the similarity of `pairs[i]` (higher = better match). A run is a cell of
 * the split (dancer fold, choreography fold); a method with several models has the runs of each.
 * Null for a negative kind without pairs (validation of 16a has no freestyle).
 */
export function compareNegatives(
  pairs: readonly Pair[],
  scores: Record<string, MethodScores>,
  differences: readonly (readonly [string, string])[],
  iterations: number,
): Partial<Record<PairType, Comparison>> {
  const out: Partial<Record<PairType, Comparison>> = {};
  for (const { type } of NEGATIVES) {
    if (!pairs.some((p) => p.type === type)) continue;
    const rows = (method: MethodScores): ScoredRow[] =>
      columnsOf(method).flatMap((values, model, all) =>
        pairs.flatMap((p, i) =>
          p.type === "pos" || p.type === type
            ? [
                {
                  run: `${p.dancerFold}-${p.chFold}${all.length > 1 ? `-${model}` : ""}`,
                  cls: p.cls,
                  positive: p.type === "pos",
                  score: values[i]!,
                },
              ]
            : [],
        ),
      );
    out[type] = compare(
      Object.fromEntries(Object.entries(scores).map(([name, v]) => [name, rows(v)])),
      differences,
      { iterations, seed: BOOTSTRAP_SEED },
    );
  }
  return out;
}

const f3 = (v: number) => v.toFixed(3);

export function formatComparisons(results: Partial<Record<PairType, Comparison>>): string {
  const lines: string[] = [];
  for (const { type, label } of NEGATIVES) {
    const c = results[type];
    if (!c) continue;
    lines.push(`\nAUC im Takt gegen ${label}`);
    for (const [name, m] of Object.entries(c.methods)) {
      const folds = Object.entries(c.folds[name]!)
        .map(([f, v]) => `Fold ${f}: ${f3(v)}`)
        .join(" · ");
      lines.push(`  ${name.padEnd(6)} ${f3(m.value)}  [${f3(m.low)}, ${f3(m.high)}]   ${folds}`);
    }
    for (const [name, d] of Object.entries(c.differences))
      lines.push(
        `  ${name.replace("-", "−").padEnd(6)} ${f3(d.value)}  [${f3(d.low)}, ${f3(d.high)}]`,
      );
  }
  return lines.join("\n");
}

/** Margins of the go criteria (docs/plans/etappe-16.md), fixed before the first training. */
export const GO_MAIN_MARGIN = 0.05;
export const GO_SHIFT_SLACK = 0.01;

export interface Criterion {
  name: string;
  passed: boolean;
  detail: string;
}

/**
 * Criteria 1–3 for method `model` against the baselines (criterion 4 needs the real recordings of
 * Etappe 16c). "Better baseline" is the one with the higher mean on that metric; criterion 2
 * compares each dancer fold with the better baseline of the main metric.
 */
export function goCriteria(
  results: Partial<Record<PairType, Comparison>>,
  model: string,
  baselines: readonly string[],
): Criterion[] {
  const main = results.otherCh!;
  const shift = results.shift!;
  const best = (c: Comparison) =>
    [...baselines].sort((a, b) => c.methods[b]!.value - c.methods[a]!.value)[0]!;
  const base = best(main);
  const gain = main.methods[model]!.value - main.methods[base]!.value;
  const interval = main.differences[`${model}-${base}`]!;
  const folds = Object.entries(main.folds[model]!).map(
    ([f, v]) => [f, v - main.folds[base]![f]!] as const,
  );
  const timing = best(shift);
  const loss = shift.methods[timing]!.value - shift.methods[model]!.value;
  return [
    {
      name: "1 Hauptmetrik",
      passed: gain >= GO_MAIN_MARGIN && interval.low > 0,
      detail:
        `${model} − ${base} = ${f3(gain)} (nötig ${GO_MAIN_MARGIN}), ` +
        `Intervall [${f3(interval.low)}, ${f3(interval.high)}]`,
    },
    {
      name: "2 Jeder Tänzer-Fold",
      passed: folds.every(([, d]) => d > 0),
      detail: folds.map(([f, d]) => `Fold ${f}: ${f3(d)}`).join(" · "),
    },
    {
      name: "3 Takt",
      passed: loss <= GO_SHIFT_SLACK,
      detail:
        `${model} ${f3(shift.methods[model]!.value)}, ${timing} ` +
        `${f3(shift.methods[timing]!.value)} (höchstens ${GO_SHIFT_SLACK} darunter)`,
    },
  ];
}
