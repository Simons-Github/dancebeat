import { useCallback, useEffect, useRef, useState } from "react";
import { createSource, type AudioSource } from "@/lib/audio/sources";
import { appliesPlaybackRate, effectivePlaybackRate } from "@/lib/audio/rate";
import { audioTimeMs, gameTimeMs, type ClockOffsets } from "@/lib/audio/clock";
import type { Song } from "@/lib/types";

export type AudioClockState = "idle" | "loading" | "ready" | "error";

export interface AudioClockOptions {
  latencyMs: number;
  volume: number;
  /** Practice speed on top of the song's own rate; ignored by sources without `setRate`. */
  speed?: number;
  /**
   * Returns the shared, gesture-unlocked element for file and URL sources (see
   * src/lib/audio/unlock.ts). Called inside the effect, never during render, and only for file
   * and URL songs (with the song's source type).
   */
  element?: (type: "local" | "url") => HTMLAudioElement;
  /**
   * Returns the element a YouTube video is shown in (null: hidden player). Called inside the
   * effect, never during render.
   */
  container?: () => HTMLElement | null;
  /** Called when the audio reached its end (read from a ref, may change freely). */
  onEnded?: () => void;
  /**
   * Called when the source started playing without `play()` (YouTube: direct tap on the video).
   * Read from a ref like `onEnded`.
   */
  onExternalStart?: () => void;
  /**
   * Called when playback was paused directly in the player (YouTube: tap on the video), not by
   * `pause()`. Read from a ref like `onEnded`.
   */
  onExternalPause?: () => void;
  /** Test seam: replaces `createSource`. */
  create?: (song: Song) => AudioSource;
}

/**
 * Owns the song's AudioSource and is the only game clock:
 * `timeMs() = getTimeMs() − latency·rate − song.syncOffsetMs − choreo.offsetMs` (see `gameTimeMs`).
 * `timeMs` keeps its identity; offsets are read from refs, so loops never need to restart.
 */
export function useAudioClock(song: Song | null, opts: AudioClockOptions) {
  const src = useRef<AudioSource | null>(null);
  const [state, setState] = useState<AudioClockState>("idle");
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const latest = useRef(opts);
  latest.current = opts;
  const rate = song
    ? effectivePlaybackRate(song) * (appliesPlaybackRate(song.source) ? (opts.speed ?? 1) : 1)
    : 1;
  const offsets = useRef<ClockOffsets>({
    latencyMs: 0,
    syncOffsetMs: 0,
    choreoOffsetMs: 0,
    rate: 1,
  });
  offsets.current = {
    latencyMs: opts.latencyMs,
    syncOffsetMs: song?.syncOffsetMs ?? 0,
    choreoOffsetMs: song?.choreo.offsetMs ?? 0,
    rate,
  };

  useEffect(() => {
    src.current?.setVolume(opts.volume);
  }, [opts.volume]);

  useEffect(() => {
    if (state === "ready") src.current?.setRate?.(rate);
  }, [rate, state]);

  const songId = song?.id;
  useEffect(() => {
    // Not "ready" from the song before, when the next one comes.
    if (!song) return setState("idle");
    // A late load of a previous song must not touch this one's state.
    let cancelled = false;
    const { create, element, container } = latest.current;
    const box = container?.() ?? null;
    const type = song.source.type;
    const el =
      !create && element && (type === "local" || type === "url") ? element(type) : undefined;
    const s = create
      ? create(song)
      : createSource(song, {
          ...(el ? { element: el } : {}),
          ...(box ? { container: box } : {}),
        });
    src.current = s;
    setEnded(false);
    setError("");
    setState("loading");
    s.onEnded(() => {
      if (cancelled) return;
      setEnded(true);
      latest.current.onEnded?.();
    });
    s.onExternalStart?.(() => {
      if (cancelled) return;
      latest.current.onExternalStart?.();
    });
    s.onExternalPause?.(() => {
      if (cancelled) return;
      latest.current.onExternalPause?.();
    });
    // Runtime failure after loading (connection lost): same error state as a load failure.
    s.onError((message) => {
      if (cancelled) return;
      setError(message);
      setState("error");
    });
    // Every source loads without a gesture. Spotify needs one only for `activateElement()`, which
    // its play() calls; a refused start is retried by the tap on "Zum Starten tippen".
    s.load()
      .then(() => {
        if (cancelled) return;
        s.setVolume(latest.current.volume);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setState("error");
      });
    return () => {
      cancelled = true;
      s.destroy();
      if (src.current === s) src.current = null;
    };
    // The source depends on the song identity only; a re-render with a new object is the same song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);

  const timeMs = useCallback(
    () => (src.current ? gameTimeMs(src.current.getTimeMs(), offsets.current) : 0),
    [],
  );

  /** Jumps to a game time (choreography time), not before the start of the audio. */
  const seekMs = useCallback((gameMs: number) => {
    src.current?.seek(Math.max(0, audioTimeMs(gameMs, offsets.current)));
  }, []);

  /** Shows a start failure (e.g. `play()` rejected with a real error) like a runtime error. */
  const reportError = useCallback((message: string) => {
    setError(message);
    setState("error");
  }, []);

  return { source: src, state, error, ended, timeMs, seekMs, rate, reportError };
}
