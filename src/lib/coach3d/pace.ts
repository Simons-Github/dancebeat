/** Frames per judgement; the first ones after a start are not counted. */
const WINDOW = 90;
const SKIP = 30;
/** Mean time between two frames that counts as too slow (below about 38 fps). */
export const SLOW_FRAME_MS = 26;
/** A longer gap is a pause of the page, not a slow frame. */
const PAUSE_MS = 400;

/** Says once whether a device cannot keep up, from the times of the animation frames. */
export class PaceMeter {
  private last = 0;
  private seen = 0;
  private sum = 0;
  private done = false;

  reset() {
    this.last = 0;
    this.seen = 0;
    this.sum = 0;
  }

  /** True exactly once, when the frames of a whole window came too slowly. */
  tooSlow(frameMs: number): boolean {
    if (this.done) return false;
    const gap = this.last ? frameMs - this.last : 0;
    this.last = frameMs;
    if (gap <= 0 || gap > PAUSE_MS) return false;
    if (++this.seen > SKIP) this.sum += gap;
    if (this.seen < SKIP + WINDOW) return false;
    const mean = this.sum / WINDOW;
    this.seen = SKIP;
    this.sum = 0;
    this.done = mean > SLOW_FRAME_MS;
    return this.done;
  }
}
