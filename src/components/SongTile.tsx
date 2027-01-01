import { forwardRef } from "react";
import { motion } from "framer-motion";

import { ChromeStar, HotFlame } from "@/components/Y2KIcons";
import { sceneOf } from "@/lib/sculpture/palette";
import { formatBpm } from "@/lib/library/newSong";
import { cn } from "@/lib/utils";
import type { Song } from "@/lib/types";
import { SPRING, TILE_SCALE } from "@/theme";
import { useT } from "@/lib/i18n";

/** Size of a song in the list, also used by the loading placeholders. */
export const TILE_BOX = "size-11 shrink-0 rounded-full";

interface SongTileProps {
  song: Song;
  selected: boolean;
  onSelect: () => void;
}

/**
 * A song as a drop in the colors of its scene. Its details are shown once it is selected; here they
 * are read by screen readers only.
 */
export const SongTile = forwardRef<HTMLButtonElement, SongTileProps>(
  ({ song, selected, onSelect }, ref) => {
    const t = useT();
    const { page, band } = sceneOf(song.choreo);
    return (
      <motion.button
        ref={ref}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        title={song.title}
        style={{ backgroundImage: `linear-gradient(135deg, ${[page, ...band].join(", ")})` }}
        animate={{ scale: selected ? TILE_SCALE.selected : TILE_SCALE.idle }}
        whileTap={{ scale: 0.9 }}
        transition={SPRING}
        className={cn(
          TILE_BOX,
          "relative block snap-center border-3 border-white outline-none",
          "focus-visible:ring-4 focus-visible:ring-focus",
          selected && "ring-3 ring-(--deep-ink)",
        )}
      >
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
