import { useCallback, useEffect, useRef, type RefObject } from "react";

import type { Insets } from "@/lib/sculpture/stage";

/**
 * Edges of a screen that are covered by its panel, for the 3D scene behind it. Measured when a size
 * changes, read per frame. `measure` gets both boxes; keep it outside the component.
 */
export function useFreeArea(
  root: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  measure: (root: DOMRect, panel: DOMRect) => Insets,
  /** Changes when `panel` holds another element. */
  which?: unknown,
): () => Insets {
  const free = useRef<Insets>({ left: 0, right: 0, top: 0, bottom: 0 });
  useEffect(() => {
    const a = root.current;
    const b = panel.current;
    if (!a || !b || typeof ResizeObserver === "undefined") return;
    const update = () => {
      free.current = measure(a.getBoundingClientRect(), b.getBoundingClientRect());
    };
    update();
    const size = new ResizeObserver(update);
    size.observe(a);
    size.observe(b);
    return () => size.disconnect();
  }, [root, panel, measure, which]);
  return useCallback(() => free.current, []);
}
