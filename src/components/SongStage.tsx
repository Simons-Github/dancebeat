import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

import { DancingCoach } from "@/components/coach/DancingCoach";
import { SculptureView } from "@/components/sculpture/SculptureView";
import { useT } from "@/lib/i18n";
import { danceOf, loopOf, type Dance } from "@/lib/sculpture/dance";
import { titleLines } from "@/lib/sculpture/lines";
import type { Insets } from "@/lib/sculpture/stage";
import type { Song } from "@/lib/types";

/** Wait before the neighbours are prepared, so the new song's own entrance stays smooth. */
const PREPARE_MS = 900;

function loopFor(song: Song): Dance | null {
  const dance = danceOf(song.choreo);
  return dance && loopOf(dance);
}

/**
 * The selected song in the menu: the coach dances its liveliest part between the title in chrome.
 * Decoration without music, so the frame clock drives it. Songs without 3D poses, and devices
 * without WebGL, get the simple coach and the title as text.
 */
export function SongStage({
  song,
  neighbours,
  free,
}: {
  song: Song;
  /** Songs one step away: prepared ahead. */
  neighbours: readonly Song[];
  free: () => Insets;
}) {
  const t = useT();
  const still = useReducedMotion() ?? false;
  const [failed, setFailed] = useState(false);
  const dance = useMemo(() => loopFor(song), [song]);
  const title = useMemo(() => titleLines(song.title), [song.title]);
  useEffect(() => {
    // In two steps each, so that no single frame waits for all of it.
    const timers = neighbours.flatMap((s, i) => [
      setTimeout(() => danceOf(s.choreo), PREPARE_MS * (i + 1)),
      setTimeout(() => loopFor(s), PREPARE_MS * (i + 1.5)),
    ]);
    return () => timers.forEach(clearTimeout);
  }, [neighbours]);

  const start = useRef(0);
  useEffect(() => {
    start.current = performance.now();
  }, [dance]);
  const timeMs = useCallback(() => {
    if (!dance) return 0;
    const at = dance.firstMs + (still ? 0 : performance.now() - start.current);
    return dance.wrap?.(at) ?? at;
  }, [dance, still]);
  const onFailed = useCallback(() => setFailed(true), []);

  if (dance && !failed)
    return (
      <SculptureView
        mode="home"
        dance={dance}
        title={title}
        timeMs={timeMs}
        label={t("practice.coachPreview", { title: song.title })}
        free={free}
        onFailed={onFailed}
        className="absolute inset-0"
      />
    );
  return (
    <div className="absolute inset-x-0 top-16 bottom-56 flex flex-col items-center landscape:bottom-24">
      <p aria-hidden className="font-title line-clamp-2 px-6 text-center text-5xl leading-none">
        {song.title}
      </p>
      {song.choreo.moves.length > 0 && (
        <DancingCoach song={song} className="pointer-events-none min-h-0 w-full flex-1" />
      )}
    </div>
  );
}
