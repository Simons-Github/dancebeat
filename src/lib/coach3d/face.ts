// What the coach's face does: decoration on its own clock, not part of the dance.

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

const RISE_MS = 150;
// The rating popup lies over the face for the first second; the beam has to outlast it.
const HOLD_MS = 1600;
const FALL_MS = 450;

/** How much the coach beams, 0..1, `sinceMs` after a great move. */
export function cheerAt(sinceMs: number): number {
  if (!(sinceMs > 0)) return 0;
  if (sinceMs < RISE_MS) return sinceMs / RISE_MS;
  return Math.max(0, Math.min(1, 1 - (sinceMs - RISE_MS - HOLD_MS) / FALL_MS));
}

/**
 * The start to give a cheer at `nowMs` while one from `startedMs` may still run: it goes on from
 * the level the face has, so the mouth does not snap shut between two great moves.
 */
export function cheerStart(nowMs: number, startedMs: number): number {
  return nowMs - cheerAt(nowMs - startedMs) * RISE_MS;
}
