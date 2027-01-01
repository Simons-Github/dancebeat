import { useMemo } from "react";

import { formatBpm } from "@/lib/library/newSong";
import { learnedShare, practiceBest } from "@/lib/lesson/progress";
import { lessonSections } from "@/lib/lesson/sections";
import { cn } from "@/lib/utils";
import type { Song } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { PLAYER_MOTION } from "@/theme";

/** Level meter of the player display: a few bars that never move in step. */
export function LevelBars({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-3.5 items-end gap-[3px]", className)}>
      {PLAYER_MOTION.levelDelays.map((delay) => (
        <span
          key={delay}
          className="lcd-level h-full w-[4px] bg-current"
          style={{ animationDelay: `-${delay}s` }}
        />
      ))}
    </span>
  );
}

/** A headline of the display between two bouncing notes. */
export function NoteLine({ text }: { text: string }) {
  return (
    <p className="flex items-center justify-center gap-2 text-sm font-semibold uppercase">
      <span aria-hidden className="lcd-note">
        ♫
      </span>
      <span>{text}</span>
      <span
        aria-hidden
        className="lcd-note"
        style={{ animationDelay: `-${PLAYER_MOTION.noteDelay}s` }}
      >
        ♫
      </span>
    </p>
  );
}

/** Segmented bar of the display with `value` of `total` blocks lit. */
export function SegmentBar({ value, total = 5 }: { value: number; total?: number }) {
  return (
    <span aria-hidden className="flex h-2.5 gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            "flex-1 border border-current",
            i < value ? "bg-current" : "bg-transparent",
          )}
        />
      ))}
    </span>
  );
}

interface PlayerDisplayProps {
  song: Song | undefined;
  /** While the library loads, the title stays empty instead of "Kein Song gewählt". */
  loading: boolean;
  className?: string;
}

/** The pixel display of the menu: the selected song with moving lettering. */
export function PlayerDisplay({ song, loading, className }: PlayerDisplayProps) {
  const t = useT();
  const title = loading ? " " : (song?.title ?? t("shell.banner.noSong"));
  // Tempo, level and stars stand still below; the running line carries the rest.
  // Read on every visit of the menu: practising happens on another screen.
  const learned = useMemo(() => {
    if (!song) return 0;
    const best = practiceBest(song.id, lessonSections(song.choreo));
    return Math.round(learnedShare(best) * 100);
  }, [song]);
  const ticker = song
    ? [
        song.artist,
        t("shell.tile.highscore", { score: song.highscore.toLocaleString(t.locale) }),
        ...(learned > 0 ? [t("practice.learnedShare", { percent: learned })] : []),
        "",
      ].join("  ✦  ")
    : "";
  return (
    <div className={cn("chrome-trim min-w-0 rounded-[1.4rem] p-2", className)}>
      <div className="lcd flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl px-3 py-2">
        <div aria-hidden className="flex items-center justify-between text-xs">
          <LevelBars />
          <span className="lcd-blink">♥</span>
          <span className="tracking-[-0.1em]">▮▮▮▯</span>
        </div>
        <NoteLine text={t("shell.banner.pick")} />
        <div aria-live="polite" className="min-w-0 text-center">
          {/* Keyed by song, so the title types in again on every change. */}
          <p
            key={song?.id ?? "none"}
            className="lcd-type line-clamp-2 text-[clamp(1.5rem,7.5vw,2.1rem)] leading-tight font-bold break-words landscape:line-clamp-1 landscape:text-2xl"
          >
            {title}
          </p>
          <p className="sr-only">{song?.artist}</p>
        </div>
        <p aria-hidden className="h-5 overflow-hidden text-sm whitespace-nowrap">
          <span className="lcd-ticker" data-text={ticker} />
        </p>
        <p aria-hidden className="flex items-center justify-center gap-3 text-sm font-semibold">
          {song ? (
            <>
              <span className="lcd-blink">▶</span>
              <span className="whitespace-nowrap">{formatBpm(song.bpm)} BPM</span>
              <span className="whitespace-nowrap">LVL {song.difficulty}</span>
              <span className="whitespace-nowrap">
                {"★".repeat(song.stars)}
                {"☆".repeat(Math.max(0, 5 - song.stars))}
              </span>
            </>
          ) : (
            " "
          )}
        </p>
        <SegmentBar value={song?.stars ?? 0} />
      </div>
    </div>
  );
}
