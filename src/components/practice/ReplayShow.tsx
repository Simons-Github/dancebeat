import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { Pause, Play, X } from "lucide-react";

import { SculptureView } from "@/components/sculpture/SculptureView";
import { TitleWall } from "@/components/sculpture/TitleWall";
import { Button } from "@/components/ui/button";
import { useAudioClock } from "@/hooks/useAudioClock";
import { useFreeArea } from "@/hooks/useFreeArea";
import { useWakeLock } from "@/hooks/useWakeLock";
import { PlayRefusedError } from "@/lib/audio/errors";
import { claimSharedElement, unlockAudio } from "@/lib/audio/unlock";
import { getLastDance } from "@/lib/game/session";
import { useT } from "@/lib/i18n";
import { cutAt, showCuts } from "@/lib/sculpture/cuts";
import type { Dance } from "@/lib/sculpture/dance";
import { greatMoves } from "@/lib/sculpture/quality";
import type { Insets } from "@/lib/sculpture/stage";
import { useSettings } from "@/lib/settings";
import type { Song } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The show starts this long before the first move and ends this long after the last one. */
const LEAD_MS = 4000;
const TAIL_MS = 1800;
const HEADER_PX = 84;
/** Side of the YouTube player above the controls, with its margin (pixels). */
const YOUTUBE_PX = 208;
const KEY = "size-14 shrink-0 focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6";

const abovePanel = (root: DOMRect, panel: DOMRect): Insets => ({
  left: 0,
  right: 0,
  top: root.width > root.height ? 12 : HEADER_PX,
  bottom: root.bottom - panel.top + 8,
});

/**
 * The player's last round as a live video: their own movement in front of the song title, cut to the beat, with
 * chrome where they danced a move perfectly. `onCompare` opens the comparison with the coach.
 */
export function ReplayShow({
  song,
  dance,
  onCompare,
}: {
  song: Song;
  /** The player's own movement. */
  dance: Dance;
  onCompare: () => void;
}) {
  const t = useT();
  const { choreo } = song;
  const [settings] = useSettings();
  const [playing, setPlaying] = useState(false);
  const isYouTube = song.source.type === "youtube";
  const ytRef = useRef<HTMLDivElement>(null);
  const fromMs = Math.max(song.startOffsetMs, dance.firstMs - LEAD_MS);
  const toMs = dance.lastMs + TAIL_MS;

  const audio = useAudioClock(song, {
    latencyMs: settings.latencyMs,
    volume: settings.volume,
    element: claimSharedElement,
    container: () => ytRef.current,
    onEnded: () => stop.current(),
    onExternalStart: () => setPlaying(true),
    onExternalPause: () => setPlaying(false),
  });
  const { timeMs, seekMs, source, reportError } = audio;

  /** False once paused: a start that was still pending is then rejected, which is no error. */
  const wanted = useRef(false);
  const play = useCallback(async () => {
    wanted.current = true;
    try {
      await source.current?.play();
      setPlaying(true);
    } catch (e) {
      // Refused without a tap, or paused meanwhile: the play key stays.
      setPlaying(false);
      if (wanted.current && !(e instanceof PlayRefusedError))
        reportError(e instanceof Error ? e.message : String(e));
    }
  }, [source, reportError]);
  const pause = useCallback(() => {
    wanted.current = false;
    source.current?.pause();
    setPlaying(false);
  }, [source]);
  const stop = useRef(() => {});
  stop.current = () => {
    pause();
    seekMs(fromMs);
  };
  useEffect(() => {
    if (audio.state !== "ready") return;
    seekMs(fromMs);
    void play();
  }, [audio.state, seekMs, fromMs, play]);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") pause();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [pause]);
  useWakeLock(playing);

  const plan = useMemo(
    () => showCuts(fromMs, toMs, choreo.moves, song.bpm),
    [fromMs, toMs, choreo, song.bpm],
  );
  const cuts = useCallback((at: number) => cutAt(plan, at), [plan]);

  // Chrome and drops at the moves that were danced well, as in the round itself.
  const great = useMemo(
    () => greatMoves(choreo.moves, getLastDance(song.id)?.quality ?? null),
    [choreo, song.id],
  );
  const [hit, setHit] = useState<{ id: number; great: boolean; gold: boolean } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let id = 0;
    let before = timeMs();
    const step = () => {
      raf = requestAnimationFrame(step);
      const now = timeMs();
      const move = great.find((m) => m.timeMs > before && m.timeMs <= now);
      before = now;
      if (move && playing) setHit({ id: ++id, great: true, gold: move.gold });
      const share = Math.max(0, Math.min(1, (now - fromMs) / (toMs - fromMs)));
      if (barRef.current) barRef.current.style.transform = `scaleX(${share})`;
      if (playing && now >= toMs) stop.current();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [timeMs, fromMs, toMs, great, playing]);

  const rootRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const free = useFreeArea(rootRef, panelRef, abovePanel);

  return (
    <main
      ref={rootRef}
      style={{ "--page": dance.scene.page } as CSSProperties}
      aria-label={t("replay.aria", { title: song.title })}
      className="stage-page absolute inset-0 overflow-hidden text-(--deep-ink)"
    >
      <TitleWall
        title={song.title}
        gold={hit?.gold ? hit.id : null}
        band={dance.scene.band}
        className="inset-x-4 top-24 bottom-[36%] landscape:inset-x-6 landscape:bottom-[26%]"
      />
      <SculptureView
        mode="dance"
        dance={dance}
        cuts={cuts}
        hit={hit}
        timeMs={timeMs}
        label={t("replay.show")}
        free={free}
        onFailed={onCompare}
        className="absolute inset-0"
      />
      <div className="safe-pad pointer-events-none relative flex h-full flex-col justify-between">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="font-title text-2xl leading-tight">{t("replay.title")}</h1>
            <p className="line-clamp-1 font-bold">{song.title}</p>
          </div>
          <Button
            asChild
            size="icon"
            variant="light"
            className={cn(KEY, "pointer-events-auto size-12")}
          >
            <Link to="/result/$songId" params={{ songId: song.id }} aria-label={t("replay.back")}>
              <X aria-hidden strokeWidth={3} />
            </Link>
          </Button>
        </header>
        <div
          ref={panelRef}
          className="pointer-events-auto flex w-full max-w-[28rem] flex-col gap-3 self-center"
        >
          {audio.state === "error" && (
            <p role="alert" className="rounded-2xl bg-white px-4 py-2 text-center font-bold">
              {t("practice.error")} {audio.error}
            </p>
          )}
          <div className="h-1.5 overflow-hidden rounded-full bg-white/70">
            <div ref={barRef} className="h-full origin-left scale-x-0 bg-(--deep)" />
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="deep"
              size="icon"
              className={KEY}
              disabled={audio.state !== "ready"}
              aria-label={t(playing ? "practice.pause" : "practice.play")}
              onClick={() => (playing ? pause() : void play())}
            >
              {playing ? (
                <Pause aria-hidden fill="currentColor" strokeWidth={0} />
              ) : (
                <Play aria-hidden fill="currentColor" />
              )}
            </Button>
            <Button
              variant="light"
              className="font-title h-14 min-w-0 flex-1 px-4 text-xl focus-visible:ring-4 focus-visible:ring-focus"
              onClick={() => {
                // Inside the tap: iOS starts the music on the next screen only then.
                unlockAudio();
                onCompare();
              }}
            >
              {t("replay.compare")}
            </Button>
          </div>
        </div>
      </div>
      {isYouTube && (
        <div
          ref={ytRef}
          className="absolute right-3 overflow-hidden rounded-2xl"
          style={{ width: YOUTUBE_PX - 8, height: YOUTUBE_PX - 8, top: HEADER_PX }}
        />
      )}
    </main>
  );
}
