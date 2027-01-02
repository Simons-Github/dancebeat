import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

import { DancingCoach } from "@/components/coach/DancingCoach";
import { SculptureView } from "@/components/sculpture/SculptureView";
import { TitleWall } from "@/components/sculpture/TitleWall";
import type { MenuMusic } from "@/hooks/useMenuMusic";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { paintCovers } from "@/lib/sculpture/covers";
import { danceOf, loopOf, type Dance } from "@/lib/sculpture/dance";
import { sceneOf } from "@/lib/sculpture/palette";
import type { Insets, SculptureStage } from "@/lib/sculpture/stage";
import type { Song } from "@/lib/types";

/** Wait before the neighbours are prepared, so the new song's own entrance stays smooth. */
const PREPARE_MS = 900;

function loopFor(song: Song): Dance | null {
  const dance = danceOf(song.choreo);
  return dance && loopOf(dance);
}

/**
 * The selected song in the menu: the coach dances its liveliest part in front of the big title.
 * The music of the menu drives it, or the frame clock while there is none. Songs without 3D poses, and devices
 * without WebGL, get the simple coach.
 */
export function SongStage({
  song,
  neighbours,
  covers,
  wall,
  free,
  music,
}: {
  song: Song;
  /** Songs one step away: prepared ahead. */
  neighbours: readonly Song[];
  /** Songs whose covers the stage draws for the list, the most urgent first. */
  covers: readonly Song[];
  /** Words behind the dancer instead of the song title. */
  wall?: string | undefined;
  free: () => Insets;
  /** While it plays, the dancer follows the song instead of the frame clock. */
  music: Pick<MenuMusic, "musicMs" | "dancerMs">;
}) {
  const t = useT();
  const { musicMs, dancerMs } = music;
  const still = useReducedMotion() ?? false;
  const [failed, setFailed] = useState(false);
  const dance = useMemo(() => loopFor(song), [song]);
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
    const now = performance.now();
    const heard = still ? null : musicMs();
    // Keeps the frame clock on the song, so she dances on from there when the music stops.
    if (heard !== null) start.current = now - (heard - dance.firstMs);
    const at = dance.firstMs + (still ? 0 : now - start.current);
    return dance.wrap?.(at) ?? at;
  }, [dance, still, musicMs]);
  useEffect(() => {
    dancerMs.current = dance ? timeMs : null;
    return () => {
      dancerMs.current = null;
    };
  }, [dance, timeMs, dancerMs]);
  const [stage, setStage] = useState<SculptureStage | null>(null);
  useEffect(() => (stage ? paintCovers(stage, covers) : undefined), [stage, covers]);
  const onFailed = useCallback(() => setFailed(true), []);

  const heading = (
    <TitleWall
      title={wall ?? song.title}
      band={sceneOf(song.choreo).band}
      className={cn(
        "inset-x-4 top-[calc(env(safe-area-inset-top)+4.5rem)] landscape:inset-x-[max(env(safe-area-inset-left),1.5rem)]",
        // Above the tiles of the add-song step, which are taller than the song banner.
        wall
          ? "bottom-[max(40%,24.5rem)] landscape:top-4 landscape:bottom-[max(35%,13.5rem)]"
          : "bottom-[40%] landscape:bottom-[max(30%,8rem)]",
      )}
    />
  );
  if (dance && !failed)
    return (
      <>
        {heading}
        <SculptureView
          mode="home"
          dance={dance}
          timeMs={timeMs}
          label={t("practice.coachPreview", { title: song.title })}
          free={free}
          onStage={setStage}
          onFailed={onFailed}
          className="absolute inset-0"
        />
      </>
    );
  return (
    <>
      {heading}
      {song.choreo.moves.length > 0 && (
        <DancingCoach
          song={song}
          className="pointer-events-none absolute inset-x-0 top-52 bottom-60 landscape:top-16 landscape:bottom-24"
        />
      )}
    </>
  );
}
