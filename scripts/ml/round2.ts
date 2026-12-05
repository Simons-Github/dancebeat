/** Fixed choices of the protocol of Etappe 16b-v2 (docs/plans/etappe-16.md). Pure data. */

/** Genres of Rohdaten/aist-extra/ that join the training pool. */
export const POOL_EXTRA: readonly string[] = ["BR", "KR"];
/** The new test: never used for training, validation or any choice. */
export const TEST_GENRES: readonly string[] = ["JS", "PO"];
/** Seeds of the final models; the single-seed ablation is the first. */
export const FINAL_SEEDS = [16, 17, 18] as const;

export interface EpochScore {
  epoch: number;
  otherCh: number;
  shift: number;
}

/** Mean validation curve over the folds; `histories[fold][e]` is epoch e + 1 of that fold. */
export function meanCurve(histories: readonly (readonly EpochScore[])[]): EpochScore[] {
  const epochs = histories[0]?.length ?? 0;
  if (!epochs || histories.some((h) => h.length !== epochs))
    throw new Error("Folds mit unterschiedlich vielen Epochen");
  const mean = (e: number, key: "otherCh" | "shift") =>
    histories.reduce((sum, h) => sum + h[e]![key], 0) / histories.length;
  return Array.from({ length: epochs }, (_, e) => ({
    epoch: e + 1,
    otherCh: mean(e, "otherCh"),
    shift: mean(e, "shift"),
  }));
}

export interface Choice {
  name: string;
  best: EpochScore;
  /** Whether "half a beat" is not below the B1 baseline at that epoch. */
  allowed: boolean;
}

/**
 * Selection rule of the protocol: per candidate the epoch with the highest mean main metric (the
 * earliest on ties), then the highest of those among the candidates whose half-beat metric is
 * not below B1. Null winner if none qualifies.
 */
export function chooseCandidate(
  curves: Record<string, readonly EpochScore[]>,
  b1Shift: number,
): { choices: Choice[]; winner: Choice | null } {
  const choices = Object.entries(curves).map(([name, curve]) => {
    const best = curve.reduce((a, b) => (b.otherCh > a.otherCh ? b : a));
    return { name, best, allowed: best.shift >= b1Shift };
  });
  const winner = choices
    .filter((c) => c.allowed)
    .reduce<Choice | null>((a, b) => (!a || b.best.otherCh > a.best.otherCh ? b : a), null);
  return { choices, winner };
}
