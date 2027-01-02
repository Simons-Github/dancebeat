import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useReducedMotion } from "framer-motion";
import { ArrowLeft, Home, Pause, Settings } from "lucide-react";

import { CoachView } from "@/components/coach/CoachView";
import { SculptureView } from "@/components/sculpture/SculptureView";
import { TitleWall } from "@/components/sculpture/TitleWall";
import { ComboCount } from "@/components/play/ComboCount";
import { Hud } from "@/components/play/Hud";
import {
  BlockedOverlay,
  CountdownOverlay,
  GAME_BTN,
  MessageOverlay,
  PauseMenu,
  PreparingOverlay,
} from "@/components/play/Overlays";
import { PiktoBar } from "@/components/play/PiktoBar";
import { RatingPopup } from "@/components/play/RatingPopup";
import { RatingWall } from "@/components/play/RatingWall";
import { CameraErrorPanel } from "@/components/setup/CameraErrorPanel";
import { Button } from "@/components/ui/button";
import { useAudioClock } from "@/hooks/useAudioClock";
import { useDanceVideo } from "@/hooks/useDanceVideo";
import { useDeviceMotion } from "@/hooks/useDeviceMotion";
import { usePoseTracking, type FrameInfo } from "@/hooks/usePoseTracking";
import { useScoring } from "@/hooks/useScoring";
import { SONGS_QUERY_KEY } from "@/hooks/useSongLibrary";
import { useWakeLock } from "@/hooks/useWakeLock";
import { PlayRefusedError } from "@/lib/audio/errors";
import { effectivePlaybackRate } from "@/lib/audio/rate";
import { claimSharedElement } from "@/lib/audio/unlock";
import { frameGameTimeMs } from "@/lib/audio/clock";
import { MatchGlow } from "@/lib/coach3d/match";
import { scrimCss } from "@/lib/contrast";
import { beatPulse } from "@/lib/game/beat";
import { GameController, type GameState } from "@/lib/game/controller";
import { drawCoach, drawPiktos, drawSkeleton } from "@/lib/game/draw";
import {
  coachPose,
  coachView,
  flashSchedule,
  moveFigures,
  piktoLayout,
  previewFor,
} from "@/lib/game/pikto";
import { recordResultSafely } from "@/lib/game/results";
import { RunRecorder } from "@/lib/game/recording";
import { disarmAutoStart, setLastDance, setLastResult, setLastRun } from "@/lib/game/session";
import { simulatedAngles, type SimOptions } from "@/lib/game/simulatedPlayer";
import { createVideoFollower } from "@/lib/game/videoFollower";
import { videoTargetMs } from "@/lib/game/videoSync";
import { songRepository } from "@/lib/library/repository";
import {
  MotionMeter,
  motionScoring,
  requestMotionPermission,
  type MotionSample,
  type PlayMode,
} from "@/lib/motion";
import { vibrateFor } from "@/lib/haptics";
import { isGreatMove } from "@/lib/game/popup";
import { useT } from "@/lib/i18n";
import { MOVE_WINDOW_MS, type MoveResult } from "@/lib/scorer";
import { danceOf } from "@/lib/sculpture/dance";
import { sceneOf } from "@/lib/sculpture/palette";
import { cutAt, goldCut, introCuts, type Cut } from "@/lib/sculpture/cuts";
import { DanceQuality } from "@/lib/sculpture/quality";
import { bestSection } from "@/lib/sculpture/section";
import { computeAngles, frameAt } from "@/lib/pose";
import { getSettings, useSettings } from "@/lib/settings";
import { setSfxVolume, sfx } from "@/lib/sfx";
import type { Song } from "@/lib/types";
import { cn } from "@/lib/utils";
import { COACH, COACH3D, GAME, SCRIM, SCULPTURE } from "@/theme";

/** After the last move, the game ends this long later at the latest (if the audio runs on). */
export const END_TAIL_MS = 2000;
/** "Gold Move" appears this long before a gold move. */
const GOLD_NOTICE_MS = 2500;
/** Coach canvas size from the theme, as CSS variables (portrait and landscape). */
const COACH_SIZE_VARS = {
  "--coach-size": COACH.size.portrait,
  "--coach-size-landscape": COACH.size.landscape,
} as CSSProperties;
/** Title and rating behind the dancer: under the top row, above the floor. */
const BEHIND =
  "inset-x-4 top-[calc(env(safe-area-inset-top)+13.5rem)] bottom-[28%] landscape:inset-x-6 landscape:top-[calc(17dvh+2.5rem)] landscape:bottom-[14%]";
/** Kept free under the dancer on the 3D stage. */
const STAGE_BOTTOM_PX = 24;
/** The same where the YouTube player sits in the corner: its side and margin. */
const YOUTUBE_PX = 216;
/** Simulated frames per second in the dev simulation mode. */
const SIM_FRAME_MS = 33;

const INITIAL: GameState = {
  phase: "preparing",
  count: null,
  pauseReason: null,
  bodyMissing: false,
};

/**
 * Gameplay: camera picture, pictogram bar, coach, HUD, popups, countdown and pause. All per-frame
 * work (scoring tick, pictograms, coach, skeleton, beat pulse) runs in one rAF loop and the
 * detection callback and draws to canvases; React renders only on phase changes and judgements.
 *
 * `sim` replaces the camera with the choreography's own angles plus noise: in dev builds
 * (`?sim=1`) and for the `demo` round, which shows the game without a player and is not stored.
 * `mode="motion"` plays without camera: the phone's motion sensor rates each move by intensity
 * (src/lib/motion.ts); no video, no skeleton, no camera pause. It wins over `sim`.
 */
export function GameScreen({
  song,
  sim: simOption,
  mode = "camera",
  demo = false,
}: {
  song: Song;
  sim: SimOptions | null;
  mode?: PlayMode;
  demo?: boolean;
}) {
  const t = useT();
  const motion = mode === "motion";
  const sim = motion ? null : simOption;
  const noCamera = motion || !!sim;
  const navigate = useNavigate();
  const [settings, saveSettings] = useSettings();
  const reducedMotion = useReducedMotion() ?? false;
  const choreo = song.choreo;
  const [game, setGame] = useState<GameState>(INITIAL);
  const [goldSoon, setGoldSoon] = useState(false);
  const [visible, setVisible] = useState(true);
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const controllerRef = useRef<GameController | null>(null);
  const startedRef = useRef(false);
  /** The round reached "playing" at least once (for the error overlay title). */
  const playedRef = useRef(false);
  /** The music failed to start before it ever played (`onPlayError`). */
  const startFailedRef = useRef(false);

  const skeletonRef = useRef<HTMLCanvasElement>(null);
  const piktoRef = useRef<HTMLCanvasElement>(null);
  const coachRef = useRef<HTMLCanvasElement>(null);
  const ytHostRef = useRef<HTMLDivElement>(null);
  const isYouTube = song.source.type === "youtube";
  const pulseRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Latest toggles for the loops, without restarting them.
  const showSkeleton = useRef(settings.skeleton);
  showSkeleton.current = settings.skeleton;
  const rate = effectivePlaybackRate(song);
  const pulseOn = useRef(settings.beatPulse && !reducedMotion);
  pulseOn.current = settings.beatPulse && !reducedMotion;

  const audio = useAudioClock(song, {
    latencyMs: settings.latencyMs,
    volume: settings.volume,
    element: claimSharedElement,
    container: () => ytHostRef.current,
    onEnded: () => controllerRef.current?.finish(),
    onExternalStart: () => controllerRef.current?.externalStart(),
    // Paused in the YouTube player itself: show the pause menu like the pause button.
    onExternalPause: () => controllerRef.current?.pause("user"),
  });
  // The chrome band: the coach's arms, as wide and shiny as the moves were danced.
  const dance = useMemo(() => danceOf(choreo), [choreo]);
  const quality = useMemo(
    () => dance && new DanceQuality(choreo.moves, dance.path.startMs, dance.path.endMs),
    [dance, choreo],
  );
  const onJudged = useCallback(
    (results: readonly MoveResult[], atMs: number) => {
      for (const r of results) quality?.judge(r.index, r.rating, atMs);
    },
    [quality],
  );
  const scoring = useScoring(choreo, settings.difficulty, onJudged);
  const timeMs = audio.timeMs;
  // Movement mode: sensor measurements filed under game time. Settings load after the first
  // render, so the controller reads the difficulty through a ref.
  const [meter] = useState(() => new MotionMeter());
  const difficulty = useRef(settings.difficulty);
  difficulty.current = settings.difficulty;
  const onMotion = useCallback(
    (sample: MotionSample) => {
      // Only while the music runs: the clock stands still in countdown and pause.
      if (controllerRef.current?.state.phase === "playing") meter.push(timeMs(), sample);
    },
    [meter, timeMs],
  );
  useDeviceMotion(motion, onMotion);

  useEffect(() => setSfxVolume(settings.volume), [settings.volume]);

  // Dance video (Etappe 8h-2a): shown, muted, in the coach slot. Its own element and object URL;
  // the music keeps playing through the shared audio element.
  const { url: videoUrl, onError: onVideoError } = useDanceVideo(song);
  /** The large 3D coach on a stage; the camera picture becomes a small card. */
  const stage = settings.stage;
  const showVideo = videoUrl !== null && settings.danceVideo && !stage;
  // Leaving the video (setting off, song change, unmount): stop decoding right away.
  useEffect(() => {
    if (!showVideo) return;
    const el = videoRef.current;
    return () => el?.pause();
  }, [showVideo]);
  // The stored camera is read once, then the camera starts (no restart when settings load).
  useEffect(() => setCameraId(getSettings().cameraId), []);

  // Detection loop callback: angles of the picture, filed under the time it was taken.
  // While playing it is also kept in memory for the replay, and lights up the coach's joints.
  const [recorder] = useState(() => new RunRecorder());
  const [match] = useState(() => new MatchGlow());
  const coachGlow = useCallback(() => match.next(), [match]);
  const onFrame = useCallback(
    (f: FrameInfo) => {
      const angles = f.landmarks ? computeAngles(f.landmarks, { aspect: f.aspect }) : null;
      const ctl = controllerRef.current;
      ctl?.pushFrame(angles, f.frameAgeMs);
      if (ctl?.state.phase === "playing") {
        const at = frameGameTimeMs(timeMs(), f.frameAgeMs, rate);
        recorder.push(at, angles, f.world);
        match.update(angles, frameAt(choreo.frames, at)?.angles);
      } else match.update(null, null);
      const canvas = skeletonRef.current;
      if (!canvas) return;
      if (f.videoWidth && (canvas.width !== f.videoWidth || canvas.height !== f.videoHeight)) {
        canvas.width = f.videoWidth;
        canvas.height = f.videoHeight;
      }
      drawSkeleton(canvas, showSkeleton.current ? f.landmarks : null);
    },
    [timeMs, rate, choreo, recorder, match],
  );

  const camera = usePoseTracking({
    enabled: !noCamera && cameraId !== null,
    ...(cameraId ? { cameraId } : {}),
    retryKey,
    onFrame,
    onStaleCamera: () => saveSettings({ cameraId: "" }),
  });
  const cameraReady = noCamera || camera.status === "ready";

  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  // What the end of the game hands to the result screen. The best result is stored in the song
  // first; a storage error or a slow save is logged and never keeps the player from the result.
  // GameController.finish() runs onEnd only once, so no extra guard is needed here.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const queryClient = useQueryClient();
  const finishRef = useRef(() => {});
  finishRef.current = () => {
    const snap = scoring.getSnapshot();
    const toResult = () => void navigate({ to: "/result/$songId", params: { songId: song.id } });
    if (!snap) {
      toResult();
      return;
    }
    const saved = demo
      ? Promise.resolve({ newHighscore: false })
      : recordResultSafely(songRepository, song.id, snap.score, snap.stars);
    void saved.then(({ newHighscore }) => {
      // The result was written past useSongLibrary: mark the cached list stale so the next
      // screen reloads it. No refetch now, it would hand this still-mounted screen new objects.
      void queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY, refetchType: "none" });
      // Left the game while saving (e.g. back button): stay where the player went.
      if (!mountedRef.current) return;
      setLastResult({
        songId: song.id,
        songTitle: song.title,
        score: snap.score,
        stars: snap.stars,
        mega: snap.mega,
        counts: snap.counts,
        maxCombo: snap.maxCombo,
        newHighscore,
        ...(demo ? { demo } : {}),
      });
      setLastRun(demo ? null : recorder.finish(song.id));
      quality?.settle();
      setLastDance(
        dance && quality && snap.judged > 0
          ? {
              songId: song.id,
              dance,
              quality,
              section: bestSection(dance.path, quality, dance.firstMs, dance.lastMs),
            }
          : null,
      );
      toResult();
    });
  };

  const endMs = (choreo.moves.at(-1)?.timeMs ?? 0) + MOVE_WINDOW_MS + END_TAIL_MS;
  useEffect(() => {
    const src = () => audio.source.current;
    const ctl = new GameController({
      audio: {
        // No source (yet): transient, a tap may start it.
        play: () => src()?.play() ?? Promise.reject(new PlayRefusedError("Keine Audioquelle")),
        pause: () => src()?.pause(),
        seek: (ms) => src()?.seek(ms),
      },
      timeMs: audio.timeMs,
      scoring,
      startOffsetMs: song.startOffsetMs,
      endMs,
      rate,
      // Nobody has to get into position.
      ...(demo ? { timing: { leadMs: 400 } } : {}),
      onState: (s) => {
        // Start and restart rewind the song and begin with the lead-in (count 0): measurements
        // from before belong to another song time. "Weiter" keeps them (no rewind, count 3).
        if (s.phase === "countdown" && s.count === 0) {
          meter.reset();
          recorder.reset();
          qualityRef.current?.reset();
        }
        if (s.phase === "playing") playedRef.current = true;
        setGame(s);
      },
      ...(motion ? { motion: motionScoring(meter, () => difficulty.current) } : {}),
      onEnd: () => finishRef.current(),
      // A real start failure (not a refusal): the error overlay shows it.
      onPlayError: (message) => {
        if (!playedRef.current) startFailedRef.current = true;
        audio.reportError(message);
      },
      onBeep: (n) => sfx.beep(n === 0),
    });
    controllerRef.current = ctl;
    startedRef.current = false;
    playedRef.current = false;
    startFailedRef.current = false;
    return () => {
      ctl.dispose();
      if (controllerRef.current === ctl) controllerRef.current = null;
    };
    // The controller lives as long as this song; scoring callbacks are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song.id]);

  // Auto-start: as soon as audio and camera are up (and the page is visible).
  useEffect(() => {
    if (startedRef.current || !visible) return;
    if (game.phase !== "preparing" || audio.state !== "ready" || !cameraReady) return;
    startedRef.current = true;
    controllerRef.current?.start();
  }, [game.phase, audio.state, cameraReady, visible]);

  // Keep the screen on while the round runs; in movement mode (no camera) the phone is not touched
  // and could lock mid-song. Not while paused or on an error screen: a player who walked away
  // should not come back to a drained battery.
  useWakeLock(
    (game.phase === "preparing" ||
      game.phase === "countdown" ||
      game.phase === "playing" ||
      game.phase === "blocked") &&
      audio.state !== "error" &&
      !(camera.error && !noCamera),
  );

  // One buzz per new judgement (React sees at most one per move, never per frame).
  const lastJudgement = scoring.last;
  const greatMove =
    lastJudgement && isGreatMove(lastJudgement.rating, lastJudgement.gold)
      ? lastJudgement.id
      : null;
  const hit = useMemo(
    () =>
      lastJudgement && lastJudgement.rating !== "X" && lastJudgement.rating !== "OK"
        ? {
            id: lastJudgement.id,
            great: isGreatMove(lastJudgement.rating, lastJudgement.gold),
            gold: lastJudgement.gold,
          }
        : null,
    [lastJudgement],
  );
  useEffect(() => {
    if (lastJudgement) vibrateFor(lastJudgement.rating, lastJudgement.gold, settings.haptics);
    // Only a new judgement fires; toggling the setting must not replay the last one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastJudgement]);

  // Background tab, lock screen, app switch: pause.
  useEffect(() => {
    const onVis = () => {
      const v = document.visibilityState === "visible";
      setVisible(v);
      if (!v) controllerRef.current?.pause("hidden");
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Camera lost (track ended and restarting, or failed): pause.
  useEffect(() => {
    if (!cameraReady && startedRef.current) controllerRef.current?.pause("camera");
  }, [cameraReady]);

  // Escape pauses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") controllerRef.current?.pause("user");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Camera cuts: before the dance, and after a gold move that was hit. Never while there is a move
  // to copy.
  const intro = useMemo(
    () => introCuts(song.startOffsetMs, choreo.moves[0]?.timeMs ?? 0, song.bpm),
    [song.startOffsetMs, song.bpm, choreo],
  );
  const goldRef = useRef<Cut | null>(null);
  useEffect(() => {
    goldRef.current = hit?.gold ? goldCut(timeMs(), choreo.moves) : null;
  }, [hit, choreo, timeMs]);
  const cuts = useCallback(
    (at: number) => {
      // Before the music runs (latency, lead-in) the first shot already stands.
      const first = intro[0];
      if (first && at < first.fromMs) return { ...first, toMs: Infinity };
      return cutAt(goldRef.current ? [...intro, goldRef.current] : intro, at);
    },
    [intro],
  );
  const [introOn, setIntroOn] = useState(intro.length > 0);

  const [stageFailed, setStageFailed] = useState(false);
  const onStageFailed = useCallback(() => setStageFailed(true), []);
  // The part of the screen that score and pictograms leave to the dancer.
  const areaRef = useRef<HTMLDivElement>(null);
  const freeRef = useRef({ left: 0, right: 0, top: 0, bottom: 0 });
  const free = useCallback(() => freeRef.current, []);
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // The dancer's shadow may run to the lower edge.
      const wide = innerWidth > innerHeight;
      freeRef.current = {
        left: 0,
        right: isYouTube && wide ? YOUTUBE_PX : 0,
        top: r.top,
        bottom: isYouTube && !wide ? YOUTUBE_PX : STAGE_BOTTOM_PX,
      };
    };
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    return () => size.disconnect();
  }, [isYouTube]);

  const figures = useMemo(() => moveFigures(choreo), [choreo]);
  const flashes = useMemo(() => flashSchedule(choreo.moves), [choreo]);
  const view = useMemo(() => coachView(choreo.frames), [choreo]);

  // One loop for everything that moves.
  useEffect(() => {
    let raf = 0;
    let lastSim = -Infinity;
    let gold = false;
    let before: boolean | null = null;
    // Video sync bookkeeping (wall time from the rAF timestamp, never game time).
    const follower = createVideoFollower();
    const colors = { accent: choreo.accentColor, secondary: choreo.secondaryColor };
    const loop = (frameNow?: number) => {
      raf = requestAnimationFrame(loop);
      const ctl = controllerRef.current;
      const t = timeMs();
      const v = videoRef.current;
      if (v)
        // The rAF timestamp only throttles seeks and play retries and measures the seek lag;
        // the video position always comes from `t`.
        follower.step(v, {
          nowMs: frameNow ?? 0,
          targetMs: videoTargetMs(t, choreo.offsetMs),
          playing: ctl?.state.phase === "playing",
          rate,
        });
      if (sim && ctl?.state.phase === "playing" && t - lastSim >= SIM_FRAME_MS) {
        lastSim = t;
        const angles = simulatedAngles(choreo, t, sim);
        ctl.pushFrame(angles, 0);
        recorder.push(t, angles, null);
        match.update(angles, frameAt(choreo.frames, t)?.angles);
        const canvas = skeletonRef.current;
        if (canvas) {
          if (canvas.width !== 720) canvas.width = canvas.height = 720;
          drawSkeleton(canvas, showSkeleton.current ? (coachPose(choreo.frames, t) ?? null) : null);
        }
      }
      ctl?.tick();
      if (piktoRef.current)
        drawPiktos(
          piktoRef.current,
          piktoLayout(choreo.moves, t, {
            flashes,
            reducedMotion,
            previewMs: previewFor(piktoRef.current.clientWidth, piktoRef.current.clientHeight),
          }),
          figures,
          colors,
        );
      if (coachRef.current)
        drawCoach(coachRef.current, coachPose(choreo.frames, t), view, choreo.accentColor);
      if (pulseRef.current) {
        const playing = ctl?.state.phase === "playing";
        pulseRef.current.style.opacity = String(
          playing && pulseOn.current ? beatPulse(t, song.bpm, rate) * GAME.pulse : 0,
        );
      }
      const g = choreo.moves.some(
        (m) => m.gold && m.timeMs - t > 0 && m.timeMs - t < GOLD_NOTICE_MS,
      );
      if (g !== gold) {
        gold = g;
        setGoldSoon(g);
      }
      const early = t < (intro.at(-1)?.toMs ?? -Infinity);
      if (early !== before) {
        before = early;
        setIntroOn(early);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [
    timeMs,
    choreo,
    figures,
    flashes,
    view,
    reducedMotion,
    sim,
    song.bpm,
    rate,
    recorder,
    match,
    intro,
  ]);

  // The music broke (load or runtime error): stop timers and playback; the overlay explains.
  useEffect(() => {
    if (audio.state === "error") controllerRef.current?.cancel();
  }, [audio.state]);

  const quit = () => void navigate({ to: "/" });
  const cancel = () => {
    controllerRef.current?.cancel();
    if (demo) return quit();
    disarmAutoStart(song.id);
    void navigate({ to: "/setup/$songId", params: { songId: song.id } });
  };

  const style = {
    "--page": sceneOf(choreo).page,
    "--song": choreo.accentColor,
    "--song-2": choreo.secondaryColor,
    "--hud-scrim": scrimCss(SCRIM.ink, GAME.hudScrim),
  } as CSSProperties;
  const vignette = `radial-gradient(ellipse at center, transparent 50%, ${scrimCss(SCRIM.ink, GAME.vignette)} 100%)`;
  const { phase } = game;
  const backToSetup = (
    <Button asChild size="lg" className={GAME_BTN}>
      <Link to="/setup/$songId" params={{ songId: song.id }}>
        <ArrowLeft aria-hidden />
        {t("shell.game.toSetup")}
      </Link>
    </Button>
  );
  const toLibrary = (
    <Button asChild size="lg" variant="secondary" className={GAME_BTN}>
      <Link to="/">
        <Home aria-hidden />
        {t("shell.game.toLibrary")}
      </Link>
    </Button>
  );

  let overlay = null;
  if (audio.state === "error") {
    overlay = (
      <MessageOverlay
        title={
          startFailedRef.current
            ? t("shell.game.musicFailedStart")
            : startedRef.current
              ? t("shell.game.musicAborted")
              : t("shell.game.musicFailedLoad")
        }
        actions={
          song.source.type === "spotify" ? (
            <>
              {/* Most Spotify failures (not connected, session expired) are fixed there. */}
              <Button asChild size="lg" className={GAME_BTN}>
                <Link to="/settings">
                  <Settings aria-hidden />
                  {t("shell.spotify.toSettings")}
                </Link>
              </Button>
              {toLibrary}
            </>
          ) : (
            toLibrary
          )
        }
      >
        <p className="text-base">{audio.error}</p>
      </MessageOverlay>
    );
  } else if (!noCamera && camera.error && phase !== "paused") {
    overlay = (
      <MessageOverlay title={t("shell.game.cameraRequired")} actions={backToSetup}>
        <CameraErrorPanel error={camera.error} onRetry={() => setRetryKey((k) => k + 1)} />
      </MessageOverlay>
    );
  } else if (phase === "preparing") {
    overlay = (
      <PreparingOverlay
        onCancel={cancel}
        {...(motion
          ? { label: t("shell.play.preparingMotion") }
          : demo
            ? { label: t("shell.demo.preparing") }
            : {})}
      />
    );
  } else if (phase === "countdown" && game.count !== null) {
    overlay = <CountdownOverlay count={game.count} onCancel={cancel} />;
  } else if (phase === "blocked") {
    overlay = (
      <BlockedOverlay
        onTap={() => {
          // After a reload iOS asks again; this tap is the gesture it needs.
          if (motion) void requestMotionPermission();
          controllerRef.current?.tap();
        }}
        video={isYouTube}
      />
    );
  } else if (phase === "paused") {
    overlay = (
      <PauseMenu
        reason={game.pauseReason}
        canResume={cameraReady && visible}
        cameraError={noCamera ? null : camera.error}
        skeleton={motion ? null : settings.skeleton}
        beatPulse={settings.beatPulse}
        stage={stage}
        onStage={(v) => saveSettings({ stage: v })}
        danceVideo={videoUrl && !stage ? settings.danceVideo : null}
        onDanceVideo={(v) => saveSettings({ danceVideo: v })}
        danceVideoLarge={showVideo ? settings.danceVideoLarge : null}
        onDanceVideoLarge={(v) => saveSettings({ danceVideoLarge: v })}
        onResume={() => controllerRef.current?.resume()}
        onRestart={() => controllerRef.current?.restart()}
        onQuit={quit}
        onRetryCamera={() => setRetryKey((k) => k + 1)}
        onSkeleton={(v) => saveSettings({ skeleton: v })}
        onBeatPulse={(v) => saveSettings({ beatPulse: v })}
      />
    );
  }

  const snap = scoring.snapshot;
  const on3d = stage && dance !== null && !stageFailed;
  const bigCombo = on3d && !isYouTube;
  return (
    <main
      className={cn(
        "fixed inset-0 z-50 select-none overflow-hidden",
        // Focus rings: ink on the bright page, white over the camera (AppShell).
        stage ? "stage-page text-(--deep-ink) [--focus:var(--deep-ink)]" : "bg-night text-white",
      )}
      style={style}
      aria-label={t("shell.game.aria", { title: song.title })}
    >
      {on3d && (
        // Behind the dancer: in the intro, and as chrome after a gold move. Otherwise away, so that
        // nothing stands between the player and the steps.
        <TitleWall
          title={song.title}
          shown={introOn && phase !== "preparing"}
          gold={hit?.gold ? hit.id : null}
          band={dance.scene.band}
          className={BEHIND}
        />
      )}
      {on3d && <RatingWall judgement={scoring.last} className={BEHIND} />}
      {/* YouTube's player takes the corner: the combo stays in the top row. */}
      {bigCombo && (
        <ComboCount
          combo={snap?.combo ?? 0}
          className="right-[max(env(safe-area-inset-right),1.25rem)] bottom-[max(env(safe-area-inset-bottom),1rem)] items-end landscape:right-auto landscape:left-[max(env(safe-area-inset-left),1.5rem)] landscape:items-start"
        />
      )}
      {/* Camera picture (mirrored like a mirror) with skeleton. */}
      {on3d && (
        <SculptureView
          mode="dance"
          dance={dance}
          quality={quality}
          cuts={cuts}
          timeMs={timeMs}
          label={t("shell.game.coach")}
          free={free}
          glow={coachGlow}
          hit={hit}
          maxPixelRatio={COACH3D.gamePixelRatio}
          onFailed={onStageFailed}
          className="absolute inset-0"
        />
      )}
      <div
        className={cn(
          stage
            ? "absolute bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-[max(env(safe-area-inset-left),1rem)] z-10 aspect-[3/4] w-[clamp(5.5rem,24vw,11rem)] overflow-hidden rounded-2xl ring-2 ring-white/80 landscape:w-[clamp(4.5rem,min(13vw,30dvh),13rem)]"
            : // In wide pictures the band runs off to the left; YouTube needs the right corner.
              "absolute inset-0",
          stage &&
            !isYouTube &&
            "landscape:right-[max(env(safe-area-inset-right),1rem)] landscape:left-auto",
          stage && motion && "hidden",
          stage && demo && "bg-(--deep-ink)",
          settings.mirror && "-scale-x-100",
        )}
      >
        {!noCamera && (
          <video
            ref={camera.videoRef}
            muted
            playsInline
            aria-label={t("shell.game.cameraFeed")}
            className="size-full object-cover"
          />
        )}
        {!motion && (
          <canvas
            ref={skeletonRef}
            aria-hidden
            className={cn("absolute inset-0 size-full", sim ? "object-contain" : "object-cover")}
          />
        )}
      </div>
      {!stage && (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: choreo.accentColor, opacity: GAME.tint }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: vignette }}
          />
        </>
      )}
      <div
        ref={pulseRef}
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ boxShadow: `inset 0 0 8vmin ${choreo.accentColor}`, opacity: 0 }}
      />

      {/* No z-index here: it would make a stacking context, and the YouTube host could not rise
          above the blocked layer (z-30). Tree order already puts this above the tints. */}
      <div className="safe-pad relative flex h-full flex-col gap-3">
        {/* Score, pause key and pictograms; in landscape all in one row. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 landscape:grid-cols-[auto_minmax(0,1fr)_auto] landscape:gap-x-5">
          <Hud
            score={snap?.score ?? 0}
            combo={bigCombo ? null : (snap?.combo ?? 0)}
            stars={snap?.stars ?? 0}
            mega={snap?.mega ?? false}
            ratio={snap?.ratio ?? 0}
            onCamera={!stage}
          />
          <Button
            size="icon"
            variant="light"
            aria-label={t("shell.game.pause")}
            disabled={phase !== "playing" && phase !== "countdown"}
            onClick={() => controllerRef.current?.pause("user")}
            className="size-12 shrink-0 focus-visible:ring-4 focus-visible:ring-focus landscape:order-last [&_svg]:size-6"
          >
            <Pause aria-hidden fill="currentColor" strokeWidth={0} />
          </Button>
          <div className="col-span-2 landscape:col-span-1">
            <PiktoBar canvasRef={piktoRef} goldSoon={goldSoon} />
          </div>
        </div>
        <div ref={areaRef} className="relative min-h-0 flex-1">
          {/* Coach or dance video first: the message and rating popup below paint above it (the
              large video reaches the popup in landscape). */}
          {showVideo ? (
            <video
              ref={videoRef}
              src={videoUrl}
              muted
              playsInline
              preload="auto"
              aria-label={t("shell.game.danceVideo")}
              // Broken or unplayable: back to the coach (one state change).
              onError={onVideoError}
              // Large (setting): full width in portrait, about the full area height in landscape.
              className={cn(
                "pointer-events-none absolute bottom-0 left-0 max-w-full rounded-2xl bg-black/70 object-contain",
                settings.danceVideoLarge
                  ? "h-[min(56vw,40dvh)] w-full landscape:h-full landscape:max-h-[min(34vw,75dvh)] landscape:w-[min(60vw,125dvh)]"
                  : "h-[min(36vw,28dvh)] w-[min(64vw,50dvh)] landscape:h-[min(23vw,42dvh)] landscape:w-[min(40vw,75dvh)]",
              )}
            />
          ) : stage && dance && !stageFailed ? null : stage ? (
            // No 3D poses or no WebGL for the scene: the coach on its own.
            <CoachView
              choreo={choreo}
              timeMs={timeMs}
              label={t("shell.game.coach")}
              bpm={pulseOn.current ? song.bpm : 0}
              rate={rate}
              glow={coachGlow}
              cheer={greatMove}
              maxPixelRatio={COACH3D.gamePixelRatio}
              // To the screen edges, so the stage has no visible cut.
              className="absolute -top-2 -left-4 h-[calc(100%+2rem)] w-[calc(100%+2rem)]"
            />
          ) : (
            <canvas
              ref={coachRef}
              aria-label={t("shell.game.coach")}
              role="img"
              style={COACH_SIZE_VARS}
              className="absolute bottom-0 left-0 size-(--coach-size) landscape:size-(--coach-size-landscape)"
            />
          )}
          {game.bodyMissing && phase === "playing" && (
            <p
              role="status"
              className="bg-(--hud-scrim) absolute inset-x-0 top-8 mx-auto w-fit max-w-full rounded-2xl px-4 py-2 text-center text-base font-bold"
            >
              {motion ? t("shell.game.bodyMissingMotion") : t("shell.game.bodyMissingCamera")}
            </p>
          )}
          {!on3d && <RatingPopup judgement={scoring.last} />}
          {isYouTube && (
            <div
              ref={ytHostRef}
              aria-label={t("shell.game.youtube")}
              className={cn(
                "overflow-hidden rounded-2xl",
                // Blocked: large in the middle of the screen, above the layer and tappable; the tap
                // in the iframe starts YouTube (on iOS the only way). Same node, so the player stays.
                // Otherwise bottom right, so the coach keeps the bottom left corner.
                phase === "blocked"
                  ? "pointer-events-auto fixed inset-0 z-40 m-auto size-[max(200px,min(80vw,48dvh))] ring-4 ring-focus landscape:size-[max(200px,min(45vw,60dvh))]"
                  : "pointer-events-none absolute bottom-0 right-0 z-20 size-[max(200px,min(38vw,28dvh))] landscape:size-[max(200px,min(26vw,42dvh))]",
              )}
            />
          )}
        </div>
      </div>
      {demo && (
        <Button
          asChild
          variant="deep"
          className="absolute bottom-[max(env(safe-area-inset-bottom),1rem)] left-1/2 z-20 h-11 -translate-x-1/2 px-5 text-base font-bold focus-visible:ring-4 focus-visible:ring-focus"
        >
          <Link to="/setup/$songId" params={{ songId: song.id }}>
            {t("shell.demo.inGame")}
          </Link>
        </Button>
      )}
      {import.meta.env.DEV && sim && !demo && (
        <p className="absolute bottom-2 right-3 z-20 rounded-full bg-black/70 px-3 py-1 text-xs font-bold">
          SIMULATION · Rauschen {sim.noiseDeg}° · Ausfall {Math.round(sim.missRate * 100)} %
        </p>
      )}
      {motion && (
        <p className="absolute bottom-2 right-3 z-20 rounded-full bg-black/50 px-3 py-1 text-xs font-bold text-white/90">
          {t("shell.game.motionMode")}
        </p>
      )}
      {overlay}
      <span hidden data-testid="phase">
        {phase}
      </span>
    </main>
  );
}
