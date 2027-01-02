import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";

import { ChromeStar } from "@/components/Y2KIcons";
import { Button } from "@/components/ui/button";
import { unlockAudio } from "@/lib/audio/unlock";
import { useT } from "@/lib/i18n";
import { learnedShare, practiceBest } from "@/lib/lesson/progress";
import { lessonSections } from "@/lib/lesson/sections";
import { formatBpm } from "@/lib/library/newSong";
import type { Song } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAIN =
  "font-title h-14 min-w-0 px-5 text-xl focus-visible:ring-4 focus-visible:ring-focus landscape:h-12";

interface SongBannerProps {
  song: Song | undefined;
  /** While the library loads, the title stays empty instead of "Kein Song gewählt". */
  loading?: boolean;
  /** Nobody has danced here yet: say what this is and offer the demo round. */
  intro?: boolean;
  /** The edit button; it gets a callback that moves the focus on after a delete. */
  edit: (onDeleted: () => void) => ReactNode;
  /** The song list, below the buttons (right of them in landscape). */
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** Facts about the selected song and what to do with it: dance or practise. */
export function SongBanner({
  song,
  loading = false,
  intro = false,
  edit,
  children,
  ref,
}: SongBannerProps) {
  const t = useT();
  const buttonsRef = useRef<HTMLDivElement>(null);
  const [refocus, setRefocus] = useState(0);

  // After a delete the edit button's song is gone: focus "Los geht's" for the next song, or the
  // add button when the library is empty. Runs after the new song list was rendered, because the
  // delete's refresh is queued before this update.
  useEffect(() => {
    if (refocus === 0) return;
    const target =
      buttonsRef.current?.querySelector<HTMLElement>("[data-go][href]") ??
      document.querySelector<HTMLElement>("[data-add-song]");
    target?.focus();
  }, [refocus]);

  // Read on every visit of the menu: practising happens on another screen.
  const learned = useMemo(() => {
    if (!song) return 0;
    return Math.round(learnedShare(practiceBest(song.id, lessonSections(song.choreo))) * 100);
  }, [song]);

  const go = t("shell.banner.go");
  return (
    <div
      ref={ref}
      className="relative z-10 flex w-full max-w-[28rem] shrink-0 flex-col gap-3 self-center landscape:max-w-[72rem] landscape:flex-row landscape:flex-wrap landscape:items-center landscape:gap-x-4 landscape:gap-y-2"
    >
      {intro && song && song.choreo.moves.length > 0 && (
        <div className="flex items-center gap-3 landscape:w-full">
          <p className="font-title min-w-0 flex-1 text-xl leading-[1.1] text-balance landscape:flex-none landscape:text-lg lg:landscape:text-2xl">
            {t("shell.banner.intro")}
          </p>
          <Button
            asChild
            variant="light"
            className="font-title h-12 shrink-0 gap-2 px-4 text-lg focus-visible:ring-4 focus-visible:ring-focus landscape:h-10 landscape:text-base lg:landscape:h-12 lg:landscape:text-lg [&_svg]:size-4"
          >
            {/* Inside the tap: iOS starts the music on the next screen only then. */}
            <Link
              to="/play/$songId"
              params={{ songId: song.id }}
              search={{ demo: 1 }}
              onClick={unlockAudio}
            >
              <Play aria-hidden fill="currentColor" />
              {t("shell.demo.watch")}
            </Link>
          </Button>
        </div>
      )}
      <section
        aria-label={t("shell.banner.aria")}
        className="flex min-w-0 flex-col gap-3 landscape:flex-1 landscape:flex-row landscape:items-center landscape:gap-4"
      >
        <div className="flex min-w-0 items-center gap-3 landscape:flex-1">
          <div className="min-w-0 flex-1">
            <h2
              aria-live="polite"
              className={cn(
                "font-title line-clamp-1 text-2xl leading-tight landscape:text-xl",
                song && "sr-only",
              )}
            >
              {loading ? " " : (song?.title ?? t("shell.banner.noSong"))}
            </h2>
            {song && (
              <>
                <p className="line-clamp-1 text-lg leading-tight font-bold landscape:text-base">
                  {song.artist}
                </p>
                <p className="flex flex-wrap items-center gap-x-3 text-sm font-semibold landscape:h-5 landscape:overflow-hidden">
                  <span>{formatBpm(song.bpm)} BPM</span>
                  <span>{t("shell.banner.level", { level: song.difficulty })}</span>
                  {song.highscore > 0 && (
                    <span
                      role="img"
                      aria-label={t("shell.stars.label", { count: song.stars })}
                      className="flex"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <ChromeStar
                          key={n}
                          variant={n <= song.stars ? "chrome" : "off"}
                          className="size-4"
                        />
                      ))}
                    </span>
                  )}
                  {song.highscore > 0 && (
                    <span className="tabular-nums">
                      {t("shell.banner.best", { score: song.highscore.toLocaleString(t.locale) })}
                    </span>
                  )}
                  {learned > 0 && <span>{t("practice.learnedShare", { percent: learned })}</span>}
                </p>
              </>
            )}
          </div>
          {edit(() => setRefocus((n) => n + 1))}
        </div>
        <div
          ref={buttonsRef}
          className="flex items-center gap-2 landscape:w-[clamp(13.5rem,22vw,18rem)] landscape:shrink-0"
        >
          {song ? (
            <Button asChild variant="deep" className={cn(MAIN, "flex-1")}>
              <Link to="/setup/$songId" params={{ songId: song.id }} data-go>
                {go}
              </Link>
            </Button>
          ) : (
            <Button variant="deep" disabled className={cn(MAIN, "flex-1")}>
              {go}
            </Button>
          )}
          {song && song.choreo.moves.length > 0 && (
            <Button asChild variant="light" className={MAIN}>
              {/* Inside the tap: iOS starts the music on the next screen only then. */}
              <Link to="/practice/$songId" params={{ songId: song.id }} onClick={unlockAudio}>
                {t("practice.open")}
              </Link>
            </Button>
          )}
        </div>
      </section>
      {children}
    </div>
  );
}
