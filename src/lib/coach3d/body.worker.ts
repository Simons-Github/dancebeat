/** Builds the figure off the main thread: it takes half a second on a laptop, seconds on a phone. */
import { buildBody } from "./body";

const parts = buildBody();
self.postMessage(parts, {
  transfer: parts.flatMap((p) => [
    p.positions.buffer,
    p.normals.buffer,
    p.indices.buffer,
    p.skinIndex.buffer,
    p.skinWeight.buffer,
  ]),
});
