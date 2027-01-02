import type { HandPath } from "./path";
import type { DanceQuality } from "./quality";

/**
 * Length of the dance in the sculpture. Longer stretches look worse: a whole song becomes either
 * a tangle or a plain spiral in which no movement can be seen any more.
 */
export const SECTION_MS = 25_000;
const STEP_MS = 500;
/** Hands this fast (m/s) count as fully lively; between equally good parts the livelier wins. */
const LIVELY_M_S = 1.6;
const LIVELY_SHARE = 0.35;

export interface DanceSection {
  fromMs: number;
  toMs: number;
}

/** The best danced stretch of a round. `firstMs`/`lastMs`: where there are moves. */
export function bestSection(
  path: Pick<HandPath, "liveliness">,
  quality: Pick<DanceQuality, "at">,
  firstMs: number,
  lastMs: number,
  lengthMs = SECTION_MS,
): DanceSection {
  if (lastMs - firstMs <= lengthMs) return { fromMs: firstMs, toMs: Math.max(lastMs, firstMs + 1) };
  const steps = Math.floor((lastMs - firstMs) / STEP_MS);
  const sums = [0];
  for (let i = 0; i < steps; i++) {
    const t = firstMs + i * STEP_MS;
    const lively = Math.min(1, path.liveliness(t, t + STEP_MS) / LIVELY_M_S);
    sums.push(sums[i]! + quality.at(t + STEP_MS / 2) + lively * LIVELY_SHARE);
  }
  const size = Math.floor(lengthMs / STEP_MS);
  let best = 0;
  let most = -Infinity;
  for (let i = 0; i + size < sums.length; i++) {
    const sum = sums[i + size]! - sums[i]!;
    if (sum > most + 1e-6) {
      most = sum;
      best = i;
    }
  }
  const fromMs = firstMs + best * STEP_MS;
  return { fromMs, toMs: fromMs + lengthMs };
}
