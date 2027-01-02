import { forwardRef, type CSSProperties } from "react";

import { ChromeStar, HotFlame } from "@/components/Y2KIcons";
import { useCover } from "@/lib/sculpture/covers";
import { sceneOf } from "@/lib/sculpture/palette";
import { formatBpm } from "@/lib/library/newSong";
import { cn } from "@/lib/utils";
import type { Song } from "@/lib/types";
import { useT } from "@/lib/i18n";

interface SongTileProps {
  song: Song;
  selected: boolean;
  onSelect: () => void;
}

/**
 * A song in the list as a cover: its page color, its title and its dancer. The details are shown
 * once it is selected; here they are read by screen readers only.
 */
export const SongTile = forwardRef<HTMLButtonElement, SongTileProps>(
  ({ song, selected, onSelect }, ref) => {
    const t = useT();
    const cover = useCover(song);
    return (
      <button
        ref={ref}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        style={{ "--page": sceneOf(song.choreo).page } as CSSProperties}
        className={cn(
          "font-title stage-page relative block h-30 w-26 snap-center overflow-hidden rounded-2xl text-left outline-none",
          "landscape:h-[clamp(5rem,18dvh,9rem)] landscape:w-[clamp(5.5rem,16dvh,8rem)]",
          "ring-white focus-visible:ring-4 focus-visible:ring-focus",
          selected ? "ring-4" : "ring-1",
        )}
      >
        {cover && (
          <img
            src={cover}
            alt=""
            draggable={false}
            className="absolute inset-x-0 bottom-0 h-[78%] w-full object-cover object-top"
          />
        )}
        <span className="absolute inset-x-2 top-1.5 line-clamp-2 text-base leading-[0.95] landscape:text-[clamp(0.875rem,2.5dvh,1.25rem)] landscape:leading-[0.95]">
          {song.title}
        </span>
        <span className="sr-only">
          {" "}
          <span>{song.artist}</span> <span>{formatBpm(song.bpm)} BPM</span>
          <Flames level={song.difficulty} />
          <span
            role="img"
            aria-label={t("shell.tile.highscore", {
              score: song.highscore.toLocaleString(t.locale),
            })}
          />
          <Stars count={song.stars} />
        </span>
      </button>
    );
  },
);
SongTile.displayName = "SongTile";

function Flames({ level }: { level: number }) {
  const t = useT();
  return (
    <span role="img" aria-label={t("shell.tile.difficulty", { level })}>
      {[1, 2, 3].map((n) => (
        <HotFlame key={n} on={n <= level} />
      ))}
    </span>
  );
}

function Stars({ count }: { count: number }) {
  const t = useT();
  return (
    <span role="img" aria-label={t("shell.stars.label", { count })}>
      {[1, 2, 3, 4, 5].map((n) => (
        <ChromeStar key={n} variant={n <= count ? "chrome" : "off"} />
      ))}
    </span>
  );
}
