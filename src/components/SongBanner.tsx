import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FastForward, Rewind } from "lucide-react";

import { AddSongDialog } from "@/components/AddSongDialog";
import { EditSongDialog } from "@/components/EditSongDialog";
import { PlayerDisplay } from "@/components/PlayerDisplay";
import { Button } from "@/components/ui/button";
import type { SongDetailsPatch } from "@/hooks/useSongLibrary";
import type { Song } from "@/lib/types";
import { useT } from "@/lib/i18n";

// Keys on the wheel: round icons on the chrome ring in portrait, square pixel keys in landscape.
const KEY =
  "engraved size-12 shrink-0 rounded-full focus-visible:ring-4 focus-visible:ring-focus landscape:pixel-key landscape:size-11 landscape:rounded-xl [&_svg]:size-6";
const GO =
  "wheel-go btn-pill aspect-square size-[92%] rounded-full px-1 text-center text-lg leading-tight whitespace-normal [grid-area:go] focus-visible:ring-4 focus-visible:ring-focus landscape:aspect-auto landscape:h-11 landscape:w-full landscape:rounded-xl landscape:text-base";

interface SongBannerProps {
  song: Song | undefined;
  onSaveDetails: (song: Song, patch: SongDetailsPatch) => Promise<void>;
  onRemove: (song: Song) => Promise<void>;
  onRegenerate: (song: Song, difficulty: 1 | 2 | 3) => Promise<Song>;
  onSetVideo: (song: Song, video: Blob | undefined) => Promise<Song>;
  onCheckMusicVideo: (song: Song) => Promise<boolean>;
  onExport: (song: Song) => Promise<string>;
  onAdd: (song: Song, audio?: Blob, video?: Blob) => Promise<void>;
  onAdded: (song: Song) => void;
  /** Wheel arrows: select the previous (-1) or next (1) song; absent with fewer than two songs. */
  onStep?: ((step: -1 | 1) => void) | undefined;
  /** While the library loads, the title stays empty instead of "Kein Song gewählt". */
  loading?: boolean;
}

export function SongBanner({
  song,
  onSaveDetails,
  onRemove,
  onRegenerate,
  onSetVideo,
  onCheckMusicVideo,
  onExport,
  onAdd,
  onAdded,
  onStep,
  loading = false,
}: SongBannerProps) {
  const t = useT();
  const sectionRef = useRef<HTMLElement>(null);
  const [refocus, setRefocus] = useState(0);

  // After a delete the edit button's song is gone: focus "Los geht's" for the next song, or the
  // first enabled button (Song hinzufügen) when the library is empty. Runs after the new song
  // list was rendered, because the delete's refresh is queued before this update.
  useEffect(() => {
    if (refocus === 0) return;
    const root = sectionRef.current;
    const target =
      root?.querySelector<HTMLElement>("a[href]") ??
      root?.querySelector<HTMLElement>("button:not(:disabled)");
    target?.focus();
  }, [refocus]);

  const go = t("shell.banner.go");
  return (
    <section
      ref={sectionRef}
      aria-label={t("shell.banner.aria")}
      className="flex shrink-0 flex-col items-center gap-3 landscape:col-span-2 landscape:col-start-1 landscape:row-span-2 landscape:row-start-2 landscape:grid landscape:grid-cols-subgrid landscape:grid-rows-subgrid landscape:gap-y-3"
    >
      <PlayerDisplay
        song={song}
        loading={loading}
        className="well w-full !p-2.5 landscape:col-start-1 landscape:row-start-1 landscape:self-center"
      />
      <div className="wheel portrait:chrome-trim landscape:col-span-2 landscape:row-start-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={!onStep}
          onClick={() => onStep?.(-1)}
          aria-label={t("shell.banner.prev")}
          className={`${KEY} [grid-area:prev]`}
        >
          <Rewind aria-hidden fill="currentColor" />
        </Button>
        {song ? (
          <Button asChild className={GO}>
            <Link to="/setup/$songId" params={{ songId: song.id }}>
              {go}
            </Link>
          </Button>
        ) : (
          <Button disabled className={GO}>
            {go}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={!onStep}
          onClick={() => onStep?.(1)}
          aria-label={t("shell.banner.next")}
          className={`${KEY} [grid-area:next]`}
        >
          <FastForward aria-hidden fill="currentColor" />
        </Button>
        <AddSongDialog onAdd={onAdd} onAdded={onAdded} keyClassName={`${KEY} [grid-area:add]`} />
        <EditSongDialog
          song={song}
          onSave={onSaveDetails}
          onRemove={onRemove}
          onRegenerate={onRegenerate}
          onSetVideo={onSetVideo}
          onCheckMusicVideo={onCheckMusicVideo}
          onExport={onExport}
          onDeleted={() => setRefocus((n) => n + 1)}
          keyClassName={`${KEY} [grid-area:edit]`}
        />
      </div>
    </section>
  );
}
