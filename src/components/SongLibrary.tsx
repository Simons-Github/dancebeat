import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { Settings } from "lucide-react";

import { getSettings, saveSettings } from "@/lib/settings";

import { AddSongDialog } from "@/components/AddSongDialog";
import { EditSongDialog } from "@/components/EditSongDialog";
import { SongBanner } from "@/components/SongBanner";
import { SongStage, TITLE_SHARE } from "@/components/SongStage";
import { SongTile } from "@/components/SongTile";
import { useFreeArea } from "@/hooks/useFreeArea";
import { useSongTheme } from "@/hooks/useSongTheme";
import type { SongDetailsPatch } from "@/hooks/useSongLibrary";
import { sceneOf } from "@/lib/sculpture/palette";
import type { Insets } from "@/lib/sculpture/stage";
import type { Song } from "@/lib/types";
import { useT } from "@/lib/i18n";

const ROUND =
  "size-12 shrink-0 rounded-full bg-transparent! text-(--deep-ink) hover:bg-white/40! focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6";
/** Height of the top row over the scene, and a swipe that changes the song (pixels). */
const HEADER_PX = 78;
const SWIPE_PX = 56;

const aboveBanner = (root: DOMRect, banner: DOMRect): Insets => ({
  // In landscape the title stands to the left of the dancer (SongStage).
  left: root.width > root.height ? root.width * TITLE_SHARE : 0,
  right: 0,
  // In landscape the top row leaves the middle free.
  top: root.width > root.height ? 8 : HEADER_PX,
  bottom: root.bottom - banner.top + 8,
});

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
 * The menu: the coach of the selected song fills the screen, dancing on a CD in front of the song
 * title. A swipe or the names in the list choose another song.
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

  const at = songs.findIndex((s) => s.id === selected?.id);
  const step = (dir: -1 | 1) => {
    const next = songs[(at + dir + songs.length) % songs.length];
    if (next) select(next);
  };

  const neighbours = useMemo(
    () =>
      songs.length > 1 && at >= 0
        ? [1, -1].map((d) => songs[(at + d + songs.length) % songs.length]!)
        : [],
    [songs, at],
  );
  const rootRef = useRef<HTMLElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const free = useFreeArea(rootRef, bannerRef, aboveBanner);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const { theme } = useSongTheme();
  const scene = sceneOf(
    selected?.choreo ?? { accentColor: theme.accent, secondaryColor: theme.secondary },
  );

  return (
    <main
      ref={rootRef}
      style={{ "--page": scene.page } as CSSProperties}
      className="absolute inset-0 flex flex-col overflow-hidden stage-page text-(--deep-ink) transition-colors duration-500"
    >
      <h1 className="sr-only">{t("shell.library.title")}</h1>
      {selected && (
        <div
          className="absolute inset-0 touch-pan-y"
          onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => {
            const from = swipe.current;
            swipe.current = null;
            if (!from || songs.length < 2) return;
            const dx = e.clientX - from.x;
            if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(e.clientY - from.y))
              step(dx < 0 ? 1 : -1);
          }}
          onPointerCancel={() => (swipe.current = null)}
        >
          <SongStage song={selected} neighbours={neighbours} free={free} />
        </div>
      )}
      <div className="safe-pad pointer-events-none relative flex min-h-0 flex-1 flex-col *:pointer-events-auto">
        <header className="pointer-events-none! flex items-center gap-2 *:pointer-events-auto">
          <p aria-hidden className="font-title mr-auto text-2xl leading-none">
            DanceBeat
          </p>
          <AddSongDialog onAdd={onAdd} onAdded={select} keyClassName={ROUND} />
          <Link
            to="/settings"
            aria-label={t("shell.header.settings")}
            className={`${ROUND} grid place-items-center outline-none`}
          >
            <Settings aria-hidden />
          </Link>
        </header>
        <div className="pointer-events-none! flex min-h-0 flex-1 flex-col items-center justify-center text-center">
          {!loading && songs.length === 0 && (
            <>
              <p className="font-title text-4xl">{t("shell.library.emptyTitle")}</p>
              <p className="text-lg font-semibold">{t("shell.library.emptyBody")}</p>
            </>
          )}
        </div>
        <SongBanner
          ref={bannerRef}
          song={selected}
          loading={loading}
          edit={(onDeleted) => (
            <EditSongDialog
              song={selected}
              onSave={onSaveDetails}
              onRemove={onRemove}
              onRegenerate={onRegenerate}
              onSetVideo={onSetVideo}
              onCheckMusicVideo={onCheckMusicVideo}
              onExport={onExport}
              onDeleted={onDeleted}
              keyClassName={ROUND}
            />
          )}
        >
          {loading ? (
            <div
              role="status"
              aria-label={t("shell.library.loading")}
              className="flex h-11 items-center justify-center gap-5"
            >
              {[0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="h-5 w-24 rounded-full bg-white/60 motion-safe:animate-pulse"
                />
              ))}
            </div>
          ) : songs.length > 0 ? (
            <ul
              ref={listRef}
              aria-label={t("shell.library.list")}
              className="flex h-11 min-w-0 snap-x items-center gap-5 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] landscape:max-w-[30%] landscape:shrink-0"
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
        </SongBanner>
      </div>
    </main>
  );
}
