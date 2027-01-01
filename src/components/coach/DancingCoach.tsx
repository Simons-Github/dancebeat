import { useCallback, useDeferredValue, useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";

import { CoachView } from "@/components/coach/CoachView";
import { useT } from "@/lib/i18n";
import { getSettings } from "@/lib/settings";
import type { Song } from "@/lib/types";

/**
 * The coach dancing the selected song in the menu, without music. This is decoration, not game
 * time: there is no audio source here, so the frame clock drives it. With reduced motion the
 * coach holds the first move.
 */
export function DancingCoach({ song, className }: { song: Song; className?: string }) {
  const t = useT();
  const still = useReducedMotion() ?? false;
  // Preparing a long dance takes a moment; the title and disc of the new song come first.
  const choreo = useDeferredValue(song.choreo);
  const start = useRef(0);
  useEffect(() => {
    start.current = performance.now();
  }, [choreo]);
  const timeMs = useCallback(() => {
    const first = choreo.moves[0]?.timeMs ?? 0;
    const length = (choreo.moves.at(-1)?.timeMs ?? first) - first;
    if (still || length <= 0) return first;
    return first + ((performance.now() - start.current) % length);
  }, [choreo, still]);
  return (
    <div className={className}>
      <CoachView
        choreo={choreo}
        timeMs={timeMs}
        bpm={still || !getSettings().beatPulse ? 0 : song.bpm}
        label={t("practice.coachPreview", { title: song.title })}
        className="size-full"
      />
    </div>
  );
}
