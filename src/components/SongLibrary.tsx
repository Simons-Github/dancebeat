import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { GraduationCap, Settings } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import { unlockAudio } from "@/lib/audio/unlock";
import { getSettings, saveSettings } from "@/lib/settings";

import { DancingCoach } from "@/components/coach/DancingCoach";
import { CaseStones, StrapLoop } from "@/components/DeviceDecor";
import { Glint, HeartGem, StarGem } from "@/components/Gems";
import { SongBanner } from "@/components/SongBanner";
import { SongCover } from "@/components/SongCover";
import { SongTile, TILE_BOX } from "@/components/SongTile";
import { useSongTheme } from "@/hooks/useSongTheme";
import type { SongDetailsPatch } from "@/hooks/useSongLibrary";
import type { Song } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { DISC_EJECT, PLAYER_MOTION } from "@/theme";

interface SongLibraryProps {
  songs: Song[];
  loading: boolean;
  onSaveDetails: (song: Song, patch: SongDetailsPatch) => Promise<void>;
  onRemove: (song: Song) => Promise<void>;
  onRegenerate: (song: Song, difficulty: 1 | 2 | 3) => Promise<Song>;
  onSetVideo: (song: Song, video: Blob | undefined) => Promise<Song>;
  onCheckMusicVideo: (song: Song) => Promise<boolean>;
  onExport: (song: Song) => Promise<string>;
  onAdd: (song: Song, audio?: Blob, video?: Blob) => Promise<void>;
}

/**
 * The menu as one jelly player: disc window, pixel display with the wheel, and a rack of mini
 * discs, which is the only scrolling area.
 */
export function SongLibrary({
  songs,
  loading,
  onSaveDetails,
  onRemove,
  onRegenerate,
  onSetVideo,
  onCheckMusicVideo,
  onExport,
  onAdd,
}: SongLibraryProps) {
  const t = useT();
  const [selectedId, setSelectedId] = useState<string>(() => getSettings().lastSongId);
  const { setTheme } = useSongTheme();
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());

  const selected = songs.find((s) => s.id === selectedId) ?? songs[0];

  useEffect(() => {
    if (selected) {
      setTheme({
        accent: selected.choreo.accentColor,
        secondary: selected.choreo.secondaryColor,
        bpm: selected.bpm,
      });
    }
  }, [selected, setTheme]);

  // After coming back, bring the remembered tile into view (instantly, no animation).
  const restoredFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!selected || restoredFor.current === selected.id) return;
    restoredFor.current = selected.id;
    tileRefs.current
      .get(selected.id)
      ?.scrollIntoView?.({ behavior: "instant", inline: "center", block: "nearest" });
  }, [selected]);

  // When the carousel changes size (rotation, window resize), center the selected tile again.
  const listRef = useRef<HTMLUListElement>(null);
  const selectedRef = useRef(selected?.id);
  selectedRef.current = selected?.id;
  const hasList = !loading && songs.length > 0;
  useEffect(() => {
    const list = listRef.current;
    if (!hasList || !list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const id = selectedRef.current;
      if (id === undefined) return;
      tileRefs.current
        .get(id)
        ?.scrollIntoView?.({ behavior: "instant", inline: "center", block: "nearest" });
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasList]);

  const select = (song: Song) => {
    setSelectedId(song.id);
    saveSettings({ lastSongId: song.id });
    tileRefs.current
      .get(song.id)
      ?.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const step = (dir: -1 | 1) => {
    const at = songs.findIndex((s) => s.id === selected?.id);
    const next = songs[(at + dir + songs.length) % songs.length];
    if (next) select(next);
  };

  return (
    <main className="safe-pad flex min-h-0 flex-1 flex-col items-center !pt-2">
      <h1 className="sr-only">{t("shell.library.title")}</h1>
      <div className="relative flex min-h-0 w-full max-w-[30rem] flex-1 flex-col pt-11 landscape:max-h-[40rem] landscape:max-w-[64rem] landscape:self-center landscape:pt-0 landscape:my-auto">
        {/* Strap loop on top of the case, and the settings knob. */}
        <StrapLoop className="absolute -top-0.5 left-10 w-[4.4rem] landscape:hidden" />
        <Link
          to="/settings"
          aria-label={t("shell.header.settings")}
          className="knob chrome-trim jelly-ink absolute top-1.5 right-7 z-20 flex size-[3.4rem] items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-focus landscape:top-3 landscape:right-6 landscape:size-11"
        >
          <Settings aria-hidden className="size-6" />
        </Link>
        <div className="device-case relative z-10 mr-4 mb-4 ml-1 flex min-h-0 flex-1 flex-col gap-3 rounded-[clamp(2.5rem,17vw,4.5rem)] px-5 pt-5 pb-5 landscape:ml-2 landscape:grid landscape:grid-cols-2 landscape:grid-rows-[auto_1fr_auto] landscape:gap-x-5 landscape:gap-y-2 landscape:rounded-[2.5rem] landscape:px-6 landscape:py-4">
          {/* Side keys of the case. */}
          <span
            aria-hidden
            className="absolute top-[34%] -left-2 flex flex-col gap-3 landscape:hidden"
          >
            <span className="chrome-trim h-12 w-3 rounded-md" />
            <span className="chrome-trim h-8 w-3 rounded-md" />
          </span>
          <p
            aria-hidden
            className="font-title jelly-ink shrink-0 -skew-x-8 text-center text-3xl leading-none [text-shadow:0_2px_0_white] landscape:col-start-1 landscape:row-start-1 landscape:text-left landscape:text-2xl"
          >
            DanceBeat
          </p>
          <CaseStones className="absolute inset-x-5 bottom-[7.5rem] h-[clamp(10.25rem,25dvh,14rem)] landscape:hidden" />
          {/* Disc window; gems sit on its rim. */}
          <div className="flex min-h-24 flex-1 items-center justify-center [container-type:size] landscape:col-start-2 landscape:row-span-2 landscape:row-start-1 landscape:h-full">
            {!loading && songs.length === 0 ? (
              <div className="panel jelly-ink flex flex-col items-center gap-1 rounded-3xl px-5 py-4 text-center">
                <p className="font-title text-2xl">{t("shell.library.emptyTitle")}</p>
                <p className="text-sm font-bold">{t("shell.library.emptyBody")}</p>
              </div>
            ) : (
              <div className="relative aspect-square size-[min(94cqw,94cqh,22rem)]">
                <div className="chrome-trim well absolute inset-0 rounded-full p-[4%]">
                  <div className="relative size-full">
                    <AnimatePresence initial={false}>
                      {selected && (
                        <motion.div
                          key={selected.id}
                          className="absolute inset-0"
                          initial={{ y: "18%", scale: 0.7, opacity: 0 }}
                          animate={{ x: "0%", y: "0%", scale: 1, opacity: 1 }}
                          exit={{ x: "90%", y: "-40%", scale: 0.7, opacity: 0 }}
                          transition={DISC_EJECT}
                        >
                          <SongCover song={selected} spinning />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
                {selected && selected.choreo.moves.length > 0 && (
                  <>
                    <DancingCoach
                      song={selected}
                      className="pointer-events-none absolute -inset-x-[30%] -top-[22%] -bottom-[6%]"
                    />
                    <Link
                      to="/practice/$songId"
                      params={{ songId: selected.id }}
                      // Placed from the middle: the disc shrinks on short screens, the key does not.
                      // Inside the tap: iOS starts the music on the next screen only then.
                      onClick={unlockAudio}
                      className="candy absolute -bottom-[4%] left-[calc(50%-min(40vw,10rem))] z-10 flex h-12 items-center gap-2 rounded-full px-4 text-lg landscape:-left-[20%] font-bold whitespace-nowrap outline-none focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6"
                    >
                      <GraduationCap aria-hidden />
                      {t("practice.open")}
                    </Link>
                  </>
                )}
                <HeartGem className="absolute -right-[6%] bottom-[2%] w-[30%] rotate-12 drop-shadow-md" />
                <StarGem className="absolute -top-[2%] -left-[5%] w-[19%] -rotate-12 drop-shadow-md" />
                <Glint className="absolute top-[4%] right-0 w-[13%]" />
                <Glint
                  className="absolute bottom-[8%] -left-[8%] w-[10%]"
                  delay={PLAYER_MOTION.glintStep}
                />
                <Glint
                  className="absolute -top-[6%] left-[42%] w-[7%]"
                  delay={2 * PLAYER_MOTION.glintStep}
                />
              </div>
            )}
          </div>
          <SongBanner
            song={selected}
            onSaveDetails={onSaveDetails}
            onRemove={onRemove}
            onRegenerate={onRegenerate}
            onSetVideo={onSetVideo}
            onCheckMusicVideo={onCheckMusicVideo}
            onExport={onExport}
            onAdd={onAdd}
            onAdded={select}
            onStep={!loading && songs.length > 1 ? step : undefined}
            loading={loading}
          />
          {/* The rack. In landscape it sits right of the keys and leaves room for add and edit. */}
          <div className="z-10 rounded-full shadow-[inset_3px_5px_8px_color-mix(in_srgb,var(--shade)_45%,transparent),0_2px_0_rgb(255_255_255/0.45)] bg-[color-mix(in_srgb,var(--shade)_16%,transparent)] h-[4.5rem] min-w-0 shrink-0 landscape:col-start-2 landscape:row-start-3 landscape:mr-[6.5rem] landscape:self-center">
            {loading ? (
              <div
                role="status"
                aria-label={t("shell.library.loading")}
                className="flex h-full items-center justify-center gap-3"
              >
                {[0, 1, 2].map((n) => (
                  <div key={n} className={`${TILE_BOX} panel animate-pulse`} />
                ))}
              </div>
            ) : songs.length > 0 ? (
              <ul
                ref={listRef}
                aria-label={t("shell.library.list")}
                className="flex h-full snap-x items-center gap-2 overflow-x-auto overflow-y-hidden px-2 [scrollbar-width:none] [&>li:first-child]:ml-auto [&>li:last-child]:mr-auto"
              >
                {songs.map((song) => (
                  <li key={song.id} className="relative flex shrink-0">
                    <SongTile
                      ref={(el) => {
                        if (el) tileRefs.current.set(song.id, el);
                        else tileRefs.current.delete(song.id);
                      }}
                      song={song}
                      selected={song.id === selected?.id}
                      onSelect={() => select(song)}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
