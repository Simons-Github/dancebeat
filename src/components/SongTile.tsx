import { forwardRef } from "react";
import { motion, type MotionStyle } from "framer-motion";

import { SongCover } from "@/components/SongCover";
import { ChromeStar, HotFlame } from "@/components/Y2KIcons";
import { formatBpm } from "@/lib/library/newSong";
import { cn } from "@/lib/utils";
import type { Song } from "@/lib/types";
import { SPRING, TILE_SCALE } from "@/theme";
import { useT } from "@/lib/i18n";

/** Size of a mini disc in the rack, also used by the loading placeholders. */
export const TILE_BOX = "size-14 shrink-0 rounded-full";

interface SongTileProps {
  song: Song;
  selected: boolean;
  onSelect: () => void;
}

/**
 * A song as a mini disc in the player's rack. Its details are on the display once it is selected;
 * here they are read by screen readers only.
 */
export const SongTile = forwardRef<HTMLButtonElement, SongTileProps>(
  ({ song, selected, onSelect }, ref) => {
    const t = useT();
    return (
      <motion.button
        ref={ref}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        title={song.title}
        // Each disc is pressed in its own song colors, not in the selected song's.
        style={
          {
            "--song": song.choreo.accentColor,
            "--song-2": song.choreo.secondaryColor,
          } as MotionStyle
        }
        animate={{ scale: selected ? TILE_SCALE.selected : TILE_SCALE.idle }}
        whileTap={{ scale: 0.9 }}
        transition={SPRING}
        className={cn(
          TILE_BOX,
          "chrome-trim relative block snap-center p-[3px] outline-none",
          "focus-visible:ring-4 focus-visible:ring-focus",
          selected && "ring-[3px] ring-ink",
        )}
      >
        <SongCover song={song} spinning={selected} />
        <span className="sr-only">
          <span>{song.title}</span> <span>{song.artist}</span>{" "}
          <span>{formatBpm(song.bpm)} BPM</span>
          <Flames level={song.difficulty} />
          <span
            role="img"
            aria-label={t("shell.tile.highscore", {
              score: song.highscore.toLocaleString(t.locale),
            })}
          />
          <Stars count={song.stars} />
        </span>
      </motion.button>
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
