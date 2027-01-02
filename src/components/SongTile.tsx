import { forwardRef } from "react";

import { ChromeStar, HotFlame } from "@/components/Y2KIcons";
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
 * A song in the list, by name. Its details are shown once it is selected; here they are read by
 * screen readers only.
 */
export const SongTile = forwardRef<HTMLButtonElement, SongTileProps>(
  ({ song, selected, onSelect }, ref) => {
    const t = useT();
    return (
      <button
        ref={ref}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "font-title relative block h-11 max-w-56 snap-center truncate rounded-lg px-1 text-lg outline-none",
          "focus-visible:ring-4 focus-visible:ring-focus focus-visible:ring-inset",
          "after:absolute after:inset-x-1 after:bottom-1 after:h-[3px] after:rounded-full",
          selected ? "after:bg-(--deep-ink)" : "opacity-75 hover:opacity-100",
        )}
      >
        <span>{song.title}</span>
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
