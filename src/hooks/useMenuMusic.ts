import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAudioClock } from "@/hooks/useAudioClock";
import { claimSharedElement, isAudioUnlocked, unlockAudio } from "@/lib/audio/unlock";
import { danceOf, loopOf } from "@/lib/sculpture/dance";
import { useSettings } from "@/lib/settings";
import type { Song } from "@/lib/types";

/** Share of the music volume: the menu stays in the background. */
const LEVEL = 0.6;
/** Songs passed while swiping are not loaded. */
const SETTLE_MS = 350;
const FADE_MS = 500;
const TICK_MS = 50;
/** Length of the excerpt for songs without 3D poses. */
const EXCERPT_MS = 25_000;

/** The part of the song the menu repeats: the one the coach dances there. */
function excerptOf(song: Song): { fromMs: number; toMs: number } | null {
  const first = song.choreo.moves[0]?.timeMs;
  if (first === undefined) return null;
  const dance = danceOf(song.choreo);
  if (!dance) return { fromMs: first, toMs: first + EXCERPT_MS };
  const loop = loopOf(dance);
  return { fromMs: loop.firstMs, toMs: loop.lastMs };
}

export interface MenuMusic {
  /** The song has music the menu can play (a file; not YouTube, Spotify or a link). */
  available: boolean;
  playing: boolean;
  /** Song time while the music runs, else null. Stable. */
  musicMs: () => number | null;
  /** The menu puts the time of its dancer here, so the music joins in where she is. */
  dancerMs: { current: (() => number) | null };
  /** On and off; call it in a tap. */
  toggle: () => void;
}

/**
 * Music in the menu: the excerpt the coach dances, in step with her. Browsers allow sound only
 * after a gesture, so it starts with the first tap or key anywhere (at once when coming back from
 * another screen) unless it was switched off. Nothing is downloaded before that.
 */
export function useMenuMusic(song: Song | undefined, paused: boolean): MenuMusic {
  const [settings, saveSettings] = useSettings();
  const [allowed, setAllowed] = useState(isAudioUnlocked);
  const [settled, setSettled] = useState<Song | null>(null);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const [playing, setPlaying] = useState(false);
  const available = song?.source.type === "local" && song.choreo.moves.length > 0;
  const on = settings.menuMusic && allowed;

  useEffect(() => {
    if (allowed || !settings.menuMusic) return;
    const allow = () => {
      unlockAudio();
      setAllowed(true);
    };
    // `click`, not `pointerdown`: iOS does not count the latter as a gesture.
    const events = ["click", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, allow, { capture: true, once: true }));
    return () => events.forEach((e) => window.removeEventListener(e, allow, { capture: true }));
  }, [allowed, settings.menuMusic]);

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const wanted = on && available ? song : null;
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => setSettled(wanted), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [wanted]);
  // A song that is no longer selected falls silent at once. Switched off, it stays loaded.
  const current = available && settled?.id === song.id ? settled : null;

  const volume = settings.volume * LEVEL;
  const audio = useAudioClock(current, {
    latencyMs: settings.latencyMs,
    volume,
    element: claimSharedElement,
    onEnded: () => audio.seekMs(excerpt.current?.fromMs ?? 0),
  });
  const excerpt = useRef<{ fromMs: number; toMs: number } | null>(null);
  excerpt.current = useMemo(() => (current ? excerptOf(current) : null), [current]);
  const dancerMs = useRef<(() => number) | null>(null);
  const running = useRef(false);

  const { source, state, seekMs, timeMs } = audio;
  const play = state === "ready" && current !== null && on && visible && !paused;
  useEffect(() => {
    const src = source.current;
    const part = excerpt.current;
    if (!play || !src || !part) return;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const at = dancerMs.current?.() ?? part.fromMs;
    src.setVolume(0);
    seekMs(at >= part.fromMs && at < part.toMs ? at : part.fromMs);
    const since = performance.now();
    src.play().then(
      () => {
        if (gone) return;
        running.current = true;
        setPlaying(true);
        timer = setInterval(() => {
          const t = timeMs();
          if (t >= part.toMs) seekMs(part.fromMs);
          const fade = Math.min(performance.now() - since, part.toMs - t) / FADE_MS;
          src.setVolume(volume * Math.min(1, Math.max(0, fade)));
        }, TICK_MS);
      },
      () => {
        // Refused after all: the next tap asks again.
        if (!gone) setAllowed(false);
      },
    );
    return () => {
      gone = true;
      clearInterval(timer);
      running.current = false;
      setPlaying(false);
      // Already let go when the song changed or the menu closed, hence the current value.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (source.current === src) src.pause();
    };
  }, [play, current, source, seekMs, timeMs, volume]);

  const musicMs = useCallback(() => (running.current ? timeMs() : null), [timeMs]);
  const toggle = () => {
    if (playing) return void saveSettings({ menuMusic: false });
    // Only the first time: it would replace a song that is already loaded.
    if (!allowed) {
      unlockAudio();
      setAllowed(true);
    }
    saveSettings({ menuMusic: true });
  };
  return { available, playing, musicMs, dancerMs, toggle };
}
