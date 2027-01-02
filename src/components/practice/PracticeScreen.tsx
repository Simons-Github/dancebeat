import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link } from "@tanstack/react-router";
import { useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  SkipBack,
} from "lucide-react";

import { CoachView } from "@/components/coach/CoachView";
import { SculptureView } from "@/components/sculpture/SculptureView";
import { ChromeStar } from "@/components/Y2KIcons";
import { Button } from "@/components/ui/button";
import { useFreeArea } from "@/hooks/useFreeArea";
import { useAudioClock } from "@/hooks/useAudioClock";
import { usePoseTracking, type FrameInfo } from "@/hooks/usePoseTracking";
import { useWakeLock } from "@/hooks/useWakeLock";
import { frameGameTimeMs } from "@/lib/audio/clock";
import { appliesPlaybackRate } from "@/lib/audio/rate";
import { PlayRefusedError } from "@/lib/audio/errors";
import { claimSharedElement, unlockAudio } from "@/lib/audio/unlock";
import { MatchGlow } from "@/lib/coach3d/match";
import { MotionTrack, type CoachSide } from "@/lib/coach3d/motion";
import { analyzeRun, type PlayerSample } from "@/lib/feedback/analyze";
import type { RunRecording } from "@/lib/game/recording";
import { useT, type MessageKey } from "@/lib/i18n";
import {
  groupLetter,
  LEARNED_RATIO,
  passRange,
  PRACTICE_SPEEDS,
  ratePass,
  type PassResult,
  type PracticeSpeed,
} from "@/lib/lesson/practice";
import { practiceBest, savePractice } from "@/lib/lesson/progress";
import { lessonSections, type LessonSection } from "@/lib/lesson/sections";
import { computeAngles, frameAt } from "@/lib/pose";
import { danceOf } from "@/lib/sculpture/dance";
import { sceneOf } from "@/lib/sculpture/palette";
import type { Insets } from "@/lib/sculpture/stage";
import { saveSettings, useSettings } from "@/lib/settings";
import type { AngleKey, Song } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SCULPTURE } from "@/theme";

/** Index of "the whole dance" in the section strip. */
const WHOLE = -1;
const KEY_BOX = "size-12 shrink-0 focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6";
const SEGMENT =
  "h-11 min-w-0 flex-auto rounded-xl px-1.5 text-sm font-bold whitespace-nowrap outline-none focus-visible:ring-4 focus-visible:ring-focus";

/** Height of the top row over the scene (pixels). */
const HEADER_PX = 76;
const besidePanel = (root: DOMRect, panel: DOMRect): Insets => {
  const beside = root.width > root.height;
  return {
    left: 0,
    right: beside ? root.right - panel.left : 0,
    top: HEADER_PX,
    bottom: beside ? 12 : root.bottom - panel.top + 12,
  };
};

/** Side of the YouTube player in the corner of the stage, with its margin (pixels). */
const YOUTUBE_PX = 208;
const besideYouTube = (root: DOMRect, panel: DOMRect): Insets => {
  const free = besidePanel(root, panel);
  return { ...free, right: free.right + YOUTUBE_PX };
};

const levelKey = (d: number): MessageKey =>
  d < 0.34 ? "practice.level.easy" : d < 0.67 ? "practice.level.medium" : "practice.level.hard";
const jointKey = (j: AngleKey): MessageKey => `practice.joint.${j}`;
const percent = (r: number) => Math.round(r * 100);

interface PracticeScreenProps {
  song: Song;
  /** Section to open with. */
  initialSection?: number;
  /** Replay instead of practice: the player's last round next to the coach. */
  run?: RunRecording | null;
  /** Replay: back to the show instead of the result. */
  onBack?: () => void;
}

/**
 * Practice mode: the big coach dances one section in a loop, slower if wanted, seen as a mirror or
 * from behind and turnable. With the camera on, every pass is judged with the game's scoring.
 * With `run` it is the replay: the player's movement as a second figure and the weakest sections.
 */
export function PracticeScreen({
  song,
  initialSection = 0,
  run = null,
  onBack,
}: PracticeScreenProps) {
  const t = useT();
  const replay = run !== null;
  const { choreo } = song;
  const [settings] = useSettings();
  const reducedMotion = useReducedMotion() ?? false;
  const sections = useMemo(() => lessonSections(choreo), [choreo]);
  const feedback = useMemo(
    () => (run ? analyzeRun(choreo.frames, sections, run.samples) : null),
    [run, choreo, sections],
  );
  const [index, setIndex] = useState(() =>
    feedback
      ? (feedback.weakest[0] ?? WHOLE)
      : Math.min(Math.max(initialSection, WHOLE), sections.length - 1),
  );
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [speed, setSpeed] = useState<PracticeSpeed>(1);
  const [side, setSide] = useState<CoachSide>("front");
  const [cameraOn, setCameraOn] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [pass, setPass] = useState<{ n: number; result: PassResult | null }>({
    n: 1,
    result: null,
  });
  const [best, setBest] = useState(() => practiceBest(song.id, sections));
  const ytRef = useRef<HTMLDivElement>(null);
  const isYouTube = song.source.type === "youtube";
  // YouTube offers fixed speeds only, which a song with its own rate would miss.
  const canSlow =
    appliesPlaybackRate(song.source) && (!isYouTube || (song.playbackRate ?? 1) === 1);

  const section = sections[index];
  const range = useMemo(() => {
    const s = section ?? { startMs: sections[0]?.startMs ?? 0, endMs: sections.at(-1)?.endMs ?? 0 };
    return { ...s, ...passRange(s, song.bpm) };
  }, [section, sections, song.bpm]);

  const audio = useAudioClock(song, {
    latencyMs: settings.latencyMs,
    volume: settings.volume,
    speed: canSlow ? speed : 1,
    element: claimSharedElement,
    container: () => ytRef.current,
    onEnded: () => finishPass.current(),
    onExternalStart: () => setPlaying(true),
    onExternalPause: () => setPlaying(false),
  });
  const { timeMs, seekMs, source, rate, reportError } = audio;

  const samples = useRef<PlayerSample[]>([]);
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
  const rewind = useCallback(() => {
    samples.current = [];
    seekMs(range.fromMs);
  }, [seekMs, range]);

  // Another section: from its run-up, playing on if it was playing.
  useEffect(() => {
    if (audio.state !== "ready") return;
    rewind();
    setPass({ n: 1, result: null });
  }, [audio.state, rewind]);
  // Start by itself once the music is there; without a gesture the browser refuses, then the
  // player taps the play key.
  useEffect(() => {
    if (audio.state === "ready") void play();
  }, [audio.state, play]);

  const watchingRef = useRef(false);
  const finishPass = useRef(() => {});
  finishPass.current = () => {
    const judged = watchingRef.current && !replay;
    const result = judged ? ratePass(choreo, range, samples.current, settings.difficulty) : null;
    if (result?.ratio != null && section) {
      savePractice(song.id, sections, index, result.ratio);
      setBest(practiceBest(song.id, sections));
    }
    setPass((p) => ({ n: p.n + 1, result }));
    rewind();
    if (!loop) pause();
    else void play();
  };

  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const step = () => {
      raf = requestAnimationFrame(step);
      const now = timeMs();
      const share = (now - range.startMs) / (range.endMs - range.startMs || 1);
      if (barRef.current)
        barRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, share))})`;
      if (playing && now >= range.toMs) finishPass.current();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [timeMs, range, playing]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") pause();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [pause]);
  useWakeLock(playing);

  // Joints of the coach light up while the player holds them like it.
  const match = useMemo(() => new MatchGlow(side), [side]);
  const coachGlow = useCallback(() => match.next(), [match]);
  const onFrame = useCallback(
    (f: FrameInfo) => {
      const at = frameGameTimeMs(timeMs(), f.frameAgeMs, rate);
      const last = samples.current.at(-1);
      if (last && at <= last.timeMs) return;
      const angles = f.landmarks ? computeAngles(f.landmarks, { aspect: f.aspect }) : null;
      samples.current.push({ timeMs: at, angles });
      match.update(angles, frameAt(choreo.frames, at)?.angles);
    },
    [timeMs, rate, match, choreo],
  );
  const camera = usePoseTracking({
    enabled: cameraOn,
    ...(settings.cameraId ? { cameraId: settings.cameraId } : {}),
    retryKey,
    onFrame,
    onStaleCamera: () => saveSettings({ cameraId: "" }),
  });

  // The first round with the camera starts when it sees the player, not while it loads.
  const watching = cameraOn && camera.status === "ready";
  watchingRef.current = watching;
  useEffect(() => {
    if (watching) rewind();
    // Another section rewinds by itself (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching]);

  const partner = useMemo(
    () => (run?.frames.length ? new MotionTrack(run.frames, side) : null),
    [run, side],
  );
  // The replay needs two dancers side by side, which only the plain coach stage can show.
  const [noStage, setNoStage] = useState(false);
  const dance = useMemo(
    () => (replay || noStage ? null : danceOf(choreo, side)),
    [replay, noStage, choreo, side],
  );
  const onFailed = useCallback(() => setNoStage(true), []);
  const rootRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const free = useFreeArea(rootRef, panelRef, isYouTube ? besideYouTube : besidePanel);
  const learned = best.filter((b) => (b ?? 0) >= LEARNED_RATIO).length;
  const spot = feedback?.sections[index];
  const spotJoint = spot?.status === "ok" ? spot.ranked[0] : undefined;

  let status: ReactNode;
  if (audio.state === "error")
    status = (
      <p role="alert">
        {t("practice.error")} {audio.error}
      </p>
    );
  else if (replay)
    status = (
      <p>
        {!feedback?.sections.some((s) => s.status === "ok")
          ? t("replay.nothing")
          : !feedback.weakest.length
            ? t("replay.clean")
            : spotJoint && feedback.weakest.includes(index)
              ? t("replay.biggest", { joint: t(jointKey(spotJoint)) })
              : t("replay.private")}
      </p>
    );
  else if (cameraOn && camera.error)
    status = (
      <div role="alert" className="flex flex-col items-center gap-1.5 py-1">
        <p className="text-base">{camera.error.title}</p>
        <p className="font-sans font-medium">{camera.error.hint}</p>
        <button
          type="button"
          onClick={() => setRetryKey((k) => k + 1)}
          className="pixel-key flex h-11 items-center gap-2 rounded-full px-4 outline-none focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5"
        >
          <RefreshCw aria-hidden />
          {t("settings.camera.retry")}
        </button>
      </div>
    );
  else if (!cameraOn) status = <p>{t("practice.passHintNoCamera")}</p>;
  else if (camera.status !== "ready") status = <p>{t("practice.cameraStarting")}</p>;
  else if (!pass.result) status = <p>{t("practice.passHint")}</p>;
  else if (pass.result.ratio === null) status = <p>{t("practice.unseen")}</p>;
  else
    status = (
      <div className="flex flex-wrap items-center justify-center gap-x-3">
        <PassStars ratio={pass.result.ratio} />
        <span data-testid="pass-result" className="text-xl tabular-nums">
          {t("practice.best", { percent: percent(pass.result.ratio) })}
        </span>
        <span>
          {pass.result.ratio >= LEARNED_RATIO
            ? t("practice.great")
            : pass.result.focus
              ? t("practice.focus", { joint: t(jointKey(pass.result.focus)) })
              : ""}
        </span>
      </div>
    );

  return (
    <main
      ref={rootRef}
      style={{ "--page": sceneOf(choreo).page } as CSSProperties}
      aria-label={t(replay ? "replay.aria" : "practice.aria", { title: song.title })}
      className="safe-pad absolute inset-0 flex flex-col gap-2 overflow-hidden stage-page text-(--deep-ink) landscape:grid landscape:grid-cols-[minmax(0,1.15fr)_minmax(20rem,1fr)] landscape:grid-rows-[auto_minmax(0,1fr)] landscape:gap-x-5"
    >
      {dance && (
        <SculptureView
          mode="practice"
          dance={dance}
          title={song.title}
          bpm={song.bpm}
          quiet
          timeMs={timeMs}
          label={t("practice.coach")}
          free={free}
          {...(cameraOn ? { glow: coachGlow } : {})}
          onFailed={onFailed}
          className="absolute inset-0"
        />
      )}
      <header className="z-10 flex shrink-0 items-center gap-3 landscape:col-span-2">
        {onBack ? (
          <Button
            size="icon"
            variant="light"
            className={KEY_BOX}
            aria-label={t("replay.toShow")}
            onClick={() => {
              unlockAudio();
              onBack();
            }}
          >
            <ArrowLeft aria-hidden />
          </Button>
        ) : (
          <Button asChild size="icon" variant="light" className={KEY_BOX}>
            {replay ? (
              <Link to="/result/$songId" params={{ songId: song.id }} aria-label={t("replay.back")}>
                <ArrowLeft aria-hidden />
              </Link>
            ) : (
              <Link to="/" aria-label={t("practice.back")}>
                <ArrowLeft aria-hidden />
              </Link>
            )}
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="font-title line-clamp-2 text-xl leading-none">
            {replay ? t("replay.title") : song.title}
          </h1>
          <p className="jelly-ink line-clamp-1 text-sm font-bold">
            {replay
              ? song.title
              : t("practice.progress", { done: learned, total: sections.length })}
          </p>
        </div>
        {replay ? (
          <p className="jelly-ink flex flex-col text-sm font-bold">
            <span className="flex items-center gap-2">
              <span aria-hidden className="size-3 rounded-full bg-(--song)" />
              {t("replay.coachName")}
            </span>
            <span className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 rounded-full border-2 border-(--deep-ink) bg-white"
              />
              {t("replay.you")}
            </span>
          </p>
        ) : (
          <Button
            variant={cameraOn ? "deep" : "light"}
            aria-pressed={cameraOn}
            onClick={() => {
              samples.current = [];
              setPass({ n: 1, result: null });
              setCameraOn((on) => !on);
            }}
            className="h-12 shrink-0 gap-2 px-3 text-sm font-bold focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6"
          >
            {cameraOn ? <Camera aria-hidden /> : <CameraOff aria-hidden />}
            {t(cameraOn ? "practice.camera" : "practice.cameraOff")}
          </Button>
        )}
      </header>

      <div
        className={cn(
          "relative min-h-0 flex-1",
          dance && "pointer-events-none *:pointer-events-auto",
        )}
      >
        {!dance && (
          <CoachView
            choreo={choreo}
            timeMs={timeMs}
            side={side}
            partner={partner}
            // The second color is often close to the page; white stands out on every page.
            {...(replay ? { partnerColor: SCULPTURE.light } : {})}
            {...(cameraOn ? { glow: coachGlow } : {})}
            floor
            turnable
            bpm={settings.beatPulse && !reducedMotion ? song.bpm : 0}
            rate={rate}
            label={t(replay ? "replay.coach" : "practice.coach")}
            // Runs off the screen edges and under the panel, so the stage has no visible cut.
            className="absolute -top-2 -left-4 h-[calc(100%+3rem)] w-[calc(100%+2rem)] [mask-image:linear-gradient(black_calc(100%-3rem),transparent)] landscape:[mask-image:linear-gradient(90deg,black_80%,transparent)] landscape:-top-10 landscape:h-[calc(100%+3.5rem)] landscape:w-[calc(100%+3.5rem)]"
          />
        )}
        <div
          className={cn(
            "chrome-trim pointer-events-none absolute top-1 right-1 w-[clamp(6rem,26%,11rem)] overflow-hidden rounded-2xl p-1",
            !cameraOn && "hidden",
          )}
        >
          <video
            ref={camera.videoRef}
            muted
            playsInline
            aria-label={t("practice.cameraView")}
            className={cn(
              "aspect-[3/4] w-full rounded-xl bg-black/60 object-cover",
              settings.mirror && "-scale-x-100",
            )}
          />
        </div>
        {isYouTube && (
          <div
            ref={ytRef}
            className="absolute right-0 bottom-0 size-[200px] overflow-hidden rounded-2xl"
          />
        )}
        {!playing && audio.state === "ready" && (
          <button
            type="button"
            onClick={() => void play()}
            aria-label={t("practice.play")}
            className="candy absolute inset-0 m-auto flex size-20 items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-9"
          >
            <Play aria-hidden fill="currentColor" />
          </button>
        )}
      </div>

      <section
        ref={panelRef}
        className="plastic-shell relative z-10 flex shrink-0 flex-col gap-3 rounded-[1.9rem] p-3.5 landscape:max-h-full landscape:min-h-0 landscape:self-center landscape:overflow-y-auto"
      >
        <div className="chrome-trim shrink-0 rounded-[1.2rem] p-1.5">
          <div className="lcd overflow-hidden rounded-xl px-3 py-2 text-center text-sm font-semibold">
            <div aria-live="polite" className="flex min-h-9 flex-col items-center justify-center">
              {status}
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-(--deep)/15">
              <div ref={barRef} className="h-full origin-left scale-x-0 bg-(--deep)" />
            </div>
          </div>
        </div>

        <SectionStrip
          sections={sections}
          best={best}
          weakest={feedback?.weakest ?? null}
          index={index}
          onSelect={setIndex}
        />

        <div className="flex items-center gap-2.5">
          <Button
            variant="light"
            size="icon"
            className={KEY_BOX}
            aria-label={t("practice.restart")}
            onClick={() => {
              rewind();
              void play();
            }}
          >
            <SkipBack aria-hidden fill="currentColor" />
          </Button>
          <Button
            variant="deep"
            size="icon"
            className={cn(KEY_BOX, "size-14")}
            aria-label={t(playing ? "practice.pause" : "practice.play")}
            disabled={audio.state !== "ready"}
            onClick={() => (playing ? pause() : void play())}
          >
            {playing ? (
              <Pause aria-hidden fill="currentColor" />
            ) : (
              <Play aria-hidden fill="currentColor" />
            )}
          </Button>
          <Button
            variant={loop ? "deep" : "light"}
            size="icon"
            className={KEY_BOX}
            aria-label={t("practice.loop")}
            aria-pressed={loop}
            onClick={() => setLoop((l) => !l)}
          >
            <Repeat aria-hidden />
          </Button>
          {canSlow ? (
            <Segments
              label={t("practice.speed")}
              value={speed}
              onChange={(s) => {
                // Poses of the old speed do not belong to the new pass.
                rewind();
                setSpeed(s);
              }}
              options={PRACTICE_SPEEDS.map((s) => ({
                value: s,
                label: `${s.toLocaleString(t.locale)}×`,
              }))}
            />
          ) : (
            <p className="jelly-ink flex-1 text-sm font-bold">{t("practice.speedFixed")}</p>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <Segments
            label={t("practice.view")}
            value={side}
            onChange={setSide}
            options={[
              { value: "front", label: t("practice.front") },
              { value: "back", label: t("practice.behind") },
            ]}
          />
          <Button
            asChild
            variant="deep"
            className="h-11 min-w-0 flex-1 px-2 text-sm font-bold whitespace-normal focus-visible:ring-4 focus-visible:ring-focus"
          >
            {replay ? (
              <Link
                to="/practice/$songId"
                params={{ songId: song.id }}
                search={{ section: Math.max(0, index) }}
                // Inside the tap: iOS starts the music on the next screen only then.
                onClick={unlockAudio}
              >
                {t("replay.practise")}
              </Link>
            ) : (
              <Link to="/setup/$songId" params={{ songId: song.id }}>
                {t("practice.dance")}
              </Link>
            )}
          </Button>
        </div>
      </section>
    </main>
  );
}

function PassStars({ ratio }: { ratio: number }) {
  return (
    <span aria-hidden className="flex">
      {[0.2, 0.35, 0.5, LEARNED_RATIO, 0.8].map((limit) => (
        <ChromeStar key={limit} variant={ratio >= limit ? "chrome" : "off"} className="size-5" />
      ))}
    </span>
  );
}

function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-1 gap-1 rounded-2xl bg-white/55 p-1"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(SEGMENT, o.value === value ? "candy" : "jelly-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The dance as a row of parts: same letter = same movement, bars = difficulty. */
function SectionStrip({
  sections,
  best,
  weakest,
  index,
  onSelect,
}: {
  sections: readonly LessonSection[];
  best: readonly (number | null)[];
  weakest: readonly number[] | null;
  index: number;
  onSelect: (index: number) => void;
}) {
  const t = useT();
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector("[aria-pressed=true]")
      ?.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [index]);
  const tile =
    "relative flex h-16 w-14 shrink-0 snap-center flex-col items-center justify-center rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-focus";
  // Replay: the weakest parts first, then the rest in order.
  const order = weakest
    ? [...weakest, ...sections.map((s) => s.index).filter((i) => !weakest.includes(i))]
    : sections.map((s) => s.index);
  return (
    <div>
      {weakest && weakest.length > 0 && (
        <p className="jelly-ink px-1 pb-1 text-sm font-bold">{t("replay.weakest")}</p>
      )}
      <ul
        ref={listRef}
        aria-label={t("practice.sections")}
        className="-m-1 flex snap-x gap-2 overflow-x-auto p-1 pb-2 [scrollbar-width:none]"
      >
        {order.map((i) => {
          const s = sections[i];
          if (!s) return null;
          const done = (best[i] ?? 0) >= LEARNED_RATIO;
          const weak = weakest?.includes(i) ?? false;
          return (
            <li key={i} className="flex">
              <button
                type="button"
                aria-pressed={i === index}
                aria-label={[
                  t("practice.sectionAria", {
                    n: i + 1,
                    group: groupLetter(s),
                    level: t(levelKey(s.difficulty)),
                  }),
                  s.repeatOf === undefined ? "" : t("practice.repeat", { n: s.repeatOf + 1 }),
                  weak ? t("replay.weakest") : done ? t("practice.learned") : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                onClick={() => onSelect(i)}
                className={cn(
                  tile,
                  i === index ? "candy" : "pixel-key",
                  weak && "ring-2 ring-focus",
                )}
              >
                <span className="font-title text-xl leading-none font-bold">{i + 1}</span>
                <span className="text-xs leading-tight font-bold">{groupLetter(s)}</span>
                <span aria-hidden className="mt-1 flex items-end gap-0.5">
                  {[0, 0.34, 0.67].map((limit, k) => (
                    <span
                      key={limit}
                      className={cn("w-1.5 bg-current", s.difficulty < limit && "opacity-25")}
                      style={{ height: 4 + k * 2 }}
                    />
                  ))}
                </span>
                {done && (
                  <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-(--jelly-ink-base) text-white">
                    <Check aria-hidden className="size-3.5" strokeWidth={4} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
        <li className="flex">
          <button
            type="button"
            aria-pressed={index === WHOLE}
            onClick={() => onSelect(WHOLE)}
            className={cn(
              tile,
              "w-20 px-1 text-sm font-bold",
              index === WHOLE ? "candy" : "pixel-key",
            )}
          >
            {t("practice.whole")}
          </button>
        </li>
      </ul>
    </div>
  );
}
