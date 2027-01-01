// When the coach blinks: decoration on its own clock, not part of the dance.

const CLOSE_MS = 70;
const OPEN_MS = 120;
/** Pauses between the starts of two blinks, repeated. Uneven, so it does not tick. */
const GAPS_MS = [2900, 4700, 2200, 5600, 3400, 250, 4100];
const CYCLE_MS = GAPS_MS.reduce((a, b) => a + b, 0);

/** How far the lids are closed at `ms`, 0..1. `offsetMs` keeps two figures from blinking together. */
export function blinkAt(ms: number, offsetMs = 0): number {
  let t = (((ms + offsetMs) % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
  for (const gap of GAPS_MS) {
    if (t < gap) break;
    t -= gap;
  }
  if (t < CLOSE_MS) return t / CLOSE_MS;
  return Math.max(0, 1 - (t - CLOSE_MS) / OPEN_MS);
}
