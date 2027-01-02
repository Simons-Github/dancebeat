import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowLeft,
  AudioLines,
  ChevronDown,
  Music,
  Plus,
  SquarePlay,
  Video,
  type LucideIcon,
} from "lucide-react";

import { VIDEO_BEAT_MAX_BYTES, VideoChoreoPanel } from "@/components/add-song/VideoChoreoPanel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { analyzeAudio, estimateBeatPhaseMs, type OnsetEnvelope } from "@/lib/beat";
import { parseChoreoFile } from "@/lib/library/choreoFile";
import {
  ARTIST_MAX,
  BPM_MAX,
  BPM_MIN,
  DURATION_MAX_S,
  DURATION_MIN_S,
  TITLE_MAX,
  buildNewSong,
  parseSpotifyTrackUri,
  parseYouTubeId,
  validateAudioUrl,
  validateNewSongFields,
  type NewSongChoreo,
  type NewSongSource,
} from "@/lib/library/newSong";
import { spotifyStatus, type SpotifyStatus } from "@/lib/audio/spotifyAuth";
import { StorageFullError, formatMb, requestPersistentStorage } from "@/lib/library/storage";
import type { VideoImportResult } from "@/lib/library/videoImport";
import { loadMotionPack } from "@/lib/motionPack";
import type { PoseModel } from "@/lib/mediapipe";
import type { PoseEstimator } from "@/lib/poseEstimator";
import type { ChoreoFile, Song } from "@/lib/types";
import { t as translate, useT, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SONG_PALETTES } from "@/theme";

const BTN =
  "btn-pill h-12 gap-2 rounded-full px-6 text-base focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5";
const INPUT = "h-11 rounded-xl text-base md:text-base";
const ERROR =
  "rounded-xl bg-destructive px-3 py-2 text-base font-medium text-destructive-foreground";
const HINT = "text-sm text-muted-foreground";
const FIELD_ERROR = "text-sm font-medium text-destructive";

const AUDIO_ACCEPT = "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg,.mp3,.m4a,.wav,.ogg";

type Kind = "file" | "url" | "youtube" | "spotify";
/** What the first step asks: where the music comes from. */
type Source = Kind | "video";
type Difficulty = 1 | 2 | 3;
type AnalysisState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done" }
  | { status: "error"; message: string };

/** What decides the Datei tab's music: the audio file, or the dance video if switched on. */
interface MusicChoice {
  kind: Kind;
  video: boolean;
  fromVideo: boolean;
  videoFile: File | null;
  file: File | null;
}

/** The big tiles. A direct address is rare and stands below them as text. */
const TILES = [
  ["file", Music, "songs.add.source.file"],
  ["youtube", SquarePlay, "songs.add.source.link"],
  ["spotify", AudioLines, "songs.add.source.link"],
  ["video", Video, "songs.add.source.video"],
] as const satisfies readonly (readonly [Source, LucideIcon, MessageKey])[];

interface AddSongDialogProps {
  /**
   * Stores the song (and the audio for local files, the dance video if kept); rejects with
   * StorageFullError when full.
   */
  onAdd: (song: Song, audio?: Blob, video?: Blob) => Promise<void>;
  /** Called after a successful add and after the dialog closed, e.g. to select the new song. */
  onAdded?: (song: Song) => void;
  /** Pose estimator for the video import; injected in tests. Default: MediaPipe. */
  createEstimator?: (model: PoseModel) => PoseEstimator;
  /**
   * Gets the panel of the first step while it is open, otherwise null: the screen behind is its
   * stage and keeps the dancer above it. Keep its identity stable.
   */
  onSourcePanel?: (panel: HTMLElement | null) => void;
  /** Render the trigger as an icon key (player wheel) with these classes. */
  keyClassName?: string;
}

const stripExtension = (name: string) => name.replace(/\.[^./\\]+$/, "");

/**
 * Add-song button plus dialog. First one question over the stage: where does the music come from?
 * Then only what that source needs; the rest has defaults under "more options". The choreography is
 * generated, imported from a file or built from a dance video.
 */
export function AddSongDialog({
  onAdd,
  onAdded,
  createEstimator,
  onSourcePanel,
  keyClassName,
}: AddSongDialogProps) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [kind, setKind] = useState<Kind>("file");
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisState>({ status: "idle" });
  /** Onset envelope of the analyzed audio file; the video import reads the beat phase from it. */
  const [musicBeat, setMusicBeat] = useState<OnsetEnvelope | null>(null);
  const [urlLink, setUrlLink] = useState("");
  const [youtubeLink, setYoutubeLink] = useState("");
  const [spotifyLink, setSpotifyLink] = useState("");
  /** Read from sessionStorage when the Spotify tab opens (null: not checked yet). */
  const [spotifyState, setSpotifyState] = useState<SpotifyStatus | null>(null);
  const [durationClamped, setDurationClamped] = useState(false);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [bpm, setBpm] = useState("120");
  const [bpmEstimated, setBpmEstimated] = useState(false);
  const [durationS, setDurationS] = useState("180");
  const [difficulty, setDifficulty] = useState<Difficulty>(2);
  const [choreoMode, setChoreoMode] = useState<"auto" | "import" | "video">("auto");
  const [imported, setImported] = useState<ChoreoFile | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<VideoImportResult | null>(null);
  /** Video chosen in the video import; with `musicFromVideo` it is also the song's music. */
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [musicFromVideo, setMusicFromVideo] = useState(true);
  /** Keep the dance video as its own blob when the music comes from elsewhere (8h-2b-1). */
  const [keepVideo, setKeepVideo] = useState(true);
  const [titleTouched, setTitleTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Guards against a slow analysis of a previous file overwriting the current one. */
  const analysisToken = useRef(0);
  /** File the current analysis belongs to (audio file, dance video or null). */
  const analyzedMusic = useRef<File | null>(null);
  const choreoToken = useRef(0);
  const kindRef = useRef(kind);
  useEffect(() => {
    kindRef.current = kind;
  });
  /** Fields the player typed in. Prefills (file name, analysis, imported choreography) skip these. */
  const edited = useRef({
    title: false,
    artist: false,
    difficulty: false,
    bpm: false,
    duration: false,
  });

  const reset = () => {
    analysisToken.current++;
    analyzedMusic.current = null;
    choreoToken.current++;
    edited.current = {
      title: false,
      artist: false,
      difficulty: false,
      bpm: false,
      duration: false,
    };
    setUrlLink("");
    setYoutubeLink("");
    setSpotifyLink("");
    setSpotifyState(null);
    setDurationClamped(false);
    setSource(null);
    setKind("file");
    setFile(null);
    setAnalysis({ status: "idle" });
    setMusicBeat(null);
    setTitle("");
    setArtist("");
    setBpm("120");
    setBpmEstimated(false);
    setDurationS("180");
    setDifficulty(2);
    setChoreoMode("auto");
    setImported(null);
    setImportError(null);
    setVideoResult(null);
    setVideoFile(null);
    setMusicFromVideo(true);
    setKeepVideo(true);
    setTitleTouched(false);
    setError(null);
  };

  const changeOpen = (next: boolean) => {
    if (busy) return; // never close while a write is running
    if (next) reset();
    setOpen(next);
  };

  const link = kind === "youtube" ? youtubeLink : kind === "spotify" ? spotifyLink : urlLink;
  const setLink =
    kind === "youtube" ? setYoutubeLink : kind === "spotify" ? setSpotifyLink : setUrlLink;

  // A missing connection does not block adding (it can be made later), but is pointed out.
  useEffect(() => {
    if (open && kind === "spotify") setSpotifyState(spotifyStatus());
  }, [open, kind]);
  const useImport = choreoMode === "import";
  const useVideo = choreoMode === "video";
  /** The dance video's audio track is the music (Datei tab): one file, video and music in sync. */
  const videoMusic = useVideo && musicFromVideo;
  /** File analyzed and stored as the song's audio: the chosen audio file or the dance video. */
  const musicFile = videoMusic ? videoFile : file;
  /**
   * "Video behalten" is offered when the dance video is not the music: Datei tab with the switch
   * off, URL and Spotify. YouTube shows its own video.
   */
  const canKeepVideo = useVideo && kind !== "youtube" && !(kind === "file" && musicFromVideo);
  const keptVideo = canKeepVideo && keepVideo ? videoFile : null;
  /** Same limit as for the video's music (8h-1): the stored blob is read whole when playing. */
  const keptVideoTooBig = keptVideo !== null && keptVideo.size > VIDEO_BEAT_MAX_BYTES;
  // The field accepts any decimal (step "any", so the browser never blocks the submit with its own
  // message); the song keeps 0.1 BPM like the estimate.
  const bpmNum = bpm.trim() === "" ? NaN : Math.round(Number(bpm) * 10) / 10;
  const durationNum = durationS.trim() === "" ? NaN : Number(durationS);
  const errors = validateNewSongFields({
    kind,
    title,
    link,
    bpm: bpmNum,
    durationS: durationNum,
    imported: useImport && imported !== null,
    video: useVideo,
  });
  const showTitleError = titleTouched && errors.title;
  const showLinkError = link.trim() !== "" && errors.link;
  const sourceReady =
    kind === "file"
      ? musicFile !== null && analysis.status !== "busy"
      : !errors.link && link.trim() !== "";
  const choreoReady = useImport ? imported !== null : useVideo ? videoResult !== null : true;
  const canSubmit =
    !busy &&
    sourceReady &&
    choreoReady &&
    !errors.title &&
    !errors.bpm &&
    !errors.duration &&
    !keptVideoTooBig &&
    (kind !== "file" || analysis.status !== "error");

  /** Analyzes the file that becomes the song's music; a newer call wins over a slower older one. */
  const analyzeMusic = async (chosen: File | null, fromVideo: boolean) => {
    const token = ++analysisToken.current;
    analyzedMusic.current = chosen;
    setMusicBeat(null);
    setBpmEstimated(false);
    if (!chosen) {
      setAnalysis({ status: "idle" });
      return;
    }
    if (!edited.current.title) setTitle(stripExtension(chosen.name).slice(0, TITLE_MAX));
    // Like the beat detection: the whole file and its decoded samples must fit in memory.
    if (fromVideo && chosen.size > VIDEO_BEAT_MAX_BYTES) {
      setAnalysis({
        status: "error",
        message: translate("songs.add.audio.videoTooBig", { max: formatMb(VIDEO_BEAT_MAX_BYTES) }),
      });
      return;
    }
    setAnalysis({ status: "busy" });
    try {
      const result = await analyzeAudio(chosen);
      if (token !== analysisToken.current) return;
      if (!edited.current.bpm) setBpm(String(result.bpm));
      if (!edited.current.duration) {
        const seconds = Math.max(1, Math.round(result.durationMs / 1000));
        setDurationS(String(Math.min(seconds, DURATION_MAX_S)));
        setDurationClamped(seconds > DURATION_MAX_S);
      }
      setBpmEstimated(true);
      setMusicBeat(result.envelope);
      setAnalysis({ status: "done" });
    } catch (err) {
      if (token !== analysisToken.current) return;
      setAnalysis({
        status: "error",
        message: fromVideo
          ? translate("songs.add.audio.videoUnreadable")
          : err instanceof Error
            ? err.message
            : translate("songs.add.audio.analyzeFailed"),
      });
    }
  };

  /**
   * Keeps the analysis on the Datei tab's music after a change. The dance video is only read once
   * the Datei tab is open: with URL, YouTube or Spotify its sound is not the song's music.
   */
  const syncMusic = (change: Partial<MusicChoice>) => {
    const next = { kind, video: useVideo, fromVideo: musicFromVideo, videoFile, file, ...change };
    const fromVideo = next.video && next.fromVideo;
    const target = fromVideo ? next.videoFile : next.file;
    if (target === analyzedMusic.current) return;
    if (fromVideo && target && next.kind !== "file") return;
    void analyzeMusic(target, fromVideo);
  };

  const chooseAudio = (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0] ?? null;
    setFile(chosen);
    syncMusic({ file: chosen });
  };

  const chooseChoreoMode = (mode: "auto" | "import" | "video") => {
    setChoreoMode(mode);
    // The panel starts without a video, so the video's music has nothing to analyze yet.
    setVideoFile(null);
    if (mode === "video") {
      // Preset: the video's own music, unless an audio file was chosen already.
      const fromVideo = file === null;
      setMusicFromVideo(fromVideo);
      syncMusic({ video: true, fromVideo, videoFile: null });
    } else {
      syncMusic({ video: false, videoFile: null });
    }
  };

  /** Goes to the second step. What was entered for another source stays, as long as it fits. */
  const chooseSource = (next: Source) => {
    const nextKind = next === "video" ? "file" : next;
    setSource(next);
    setKind(nextKind);
    if (next === "video" && !useVideo) {
      const fromVideo = file === null;
      setChoreoMode("video");
      setVideoFile(null);
      setMusicFromVideo(fromVideo);
      syncMusic({ kind: nextKind, video: true, fromVideo, videoFile: null });
    } else if (next === "file" && videoMusic) {
      // An audio file instead of the sound of the video.
      setChoreoMode("auto");
      setVideoFile(null);
      syncMusic({ kind: nextKind, video: false, videoFile: null });
    } else syncMusic({ kind: nextKind });
  };
  // The pressed button is gone after a step: the focus goes on to the new heading.
  useEffect(() => {
    if (source !== null) headingRef.current?.focus();
  }, [source]);

  const chooseVideoFile = (chosen: File | null) => {
    setVideoFile(chosen);
    syncMusic({ videoFile: chosen });
  };

  const chooseChoreo = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    const token = ++choreoToken.current;
    setImported(null);
    setImportError(null);
    if (!chosen) return;
    try {
      const parsed = parseChoreoFile(await chosen.text());
      if (token !== choreoToken.current) return;
      setImported(parsed);
      if (!edited.current.title) setTitle(parsed.song.title);
      if (!edited.current.artist) setArtist(parsed.song.artist);
      if (!edited.current.difficulty) setDifficulty(parsed.song.difficulty);
      if (!edited.current.bpm) setBpm(String(parsed.song.bpm));
    } catch (err) {
      if (token !== choreoToken.current) return;
      setImportError(err instanceof Error ? err.message : translate("songs.add.import.readFailed"));
    }
  };

  /** BPM from the dance video's audio: only without an audio file and if not typed by hand. */
  const takeVideoBpm = (detected: number) => {
    // The decode may outlast a tab switch; read the current tab, not the one at click time.
    if (kindRef.current === "file" || edited.current.bpm) return;
    setBpm(String(detected));
    setBpmEstimated(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    let from: NewSongSource;
    if (kind === "file") from = { kind: "file" };
    else if (kind === "url") {
      const r = validateAudioUrl(link);
      if (!r.ok) return;
      from = { kind: "url", url: r.url };
    } else if (kind === "youtube") {
      const videoId = parseYouTubeId(link);
      if (!videoId) return;
      from = { kind: "youtube", videoId };
    } else {
      const trackUri = parseSpotifyTrackUri(link);
      if (!trackUri) return;
      from = { kind: "spotify", trackUri };
    }
    setBusy(true);
    setError(null);
    try {
      const palette =
        SONG_PALETTES[Math.floor(Math.random() * SONG_PALETTES.length)] ?? SONG_PALETTES[0];
      const choreo: NewSongChoreo =
        useImport && imported
          ? { type: "import", file: imported }
          : useVideo && videoResult
            ? {
                type: "video",
                choreo: videoResult.choreo,
                startOffsetMs: videoResult.startOffsetMs,
                keepVideo: keptVideo !== null,
              }
            : {
                type: "auto",
                pack: await loadMotionPack(),
                // The analysed audio file sets beat phase and energy; other sources go without.
                ...(kind === "file" &&
                  analysis.status === "done" &&
                  musicBeat && {
                    energy: musicBeat,
                    beatPhaseMs: estimateBeatPhaseMs(musicBeat, bpmNum, 0) ?? 0,
                  }),
              };
      const song = buildNewSong({
        source: from,
        title,
        artist,
        bpm: useImport && imported ? imported.song.bpm : bpmNum,
        difficulty,
        durationMs: Math.round(durationNum * 1000),
        colors: [palette.accent, palette.secondary],
        choreo,
      });
      void requestPersistentStorage().catch(() => {});
      await onAdd(
        song,
        kind === "file" ? (musicFile ?? undefined) : undefined,
        keptVideo ?? undefined,
      );
      setOpen(false);
      reset();
      onAdded?.(song);
    } catch (err) {
      setError(err instanceof StorageFullError ? err.message : translate("songs.add.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const urlHost = (() => {
    const r = validateAudioUrl(link);
    return r.ok ? new URL(r.url).host : t("songs.add.url.hostFallback");
  })();

  const numberField = (
    key: string,
    label: string,
    value: string,
    set: (v: string) => void,
    min: number,
    max: number,
    err: string | undefined,
    hint?: string,
  ) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-${key}`} className="text-base">
        {label}
      </Label>
      <Input
        id={`${id}-${key}`}
        type="number"
        inputMode={key === "bpm" ? "decimal" : "numeric"}
        step={key === "bpm" ? "any" : 1}
        min={min}
        max={max}
        value={value}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${id}-${key}-err` : hint ? `${id}-${key}-hint` : undefined}
        onChange={(e) => {
          set(e.target.value);
          if (key === "bpm") {
            edited.current.bpm = true;
            setBpmEstimated(false);
          } else {
            edited.current.duration = true;
            setDurationClamped(false);
          }
        }}
        className={INPUT}
      />
      {err ? (
        <p id={`${id}-${key}-err`} className={FIELD_ERROR}>
          {err}
        </p>
      ) : hint ? (
        <p id={`${id}-${key}-hint`} className={HINT}>
          {hint}
        </p>
      ) : null}
    </div>
  );

  const timing = !(useImport && imported) && (
    <>
      {numberField(
        "bpm",
        t("songs.add.bpm.label"),
        bpm,
        setBpm,
        BPM_MIN,
        BPM_MAX,
        errors.bpm,
        bpmEstimated ? t("songs.add.bpm.estimated") : undefined,
      )}
      {!useVideo &&
        numberField(
          "duration",
          t("songs.add.duration.label"),
          durationS,
          setDurationS,
          DURATION_MIN_S,
          DURATION_MAX_S,
          errors.duration,
          durationClamped
            ? t("songs.add.duration.clamped", { minutes: DURATION_MAX_S / 60 })
            : undefined,
        )}
    </>
  );

  const linkField = (label: string, placeholder: string, inputType: string, hint: string) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-link`} className="text-base">
        {label}
      </Label>
      <Input
        id={`${id}-link`}
        type={inputType}
        inputMode="url"
        value={link}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-invalid={showLinkError ? true : undefined}
        aria-describedby={showLinkError ? `${id}-link-err` : `${id}-link-hint`}
        onChange={(e) => setLink(e.target.value)}
        className={INPUT}
      />
      {showLinkError ? (
        <p id={`${id}-link-err`} className={FIELD_ERROR}>
          {errors.link}
        </p>
      ) : (
        <p id={`${id}-link-hint`} className={HINT}>
          {hint}
        </p>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        {keyClassName ? (
          <Button
            variant="light"
            size="icon"
            aria-label={t("songs.add.title")}
            data-add-song
            className={keyClassName}
          >
            <Plus aria-hidden />
          </Button>
        ) : (
          <Button
            variant="secondary"
            className="btn-pill h-12 min-w-0 flex-1 gap-2 px-5 text-base focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5"
          >
            <Plus aria-hidden />
            {t("songs.add.title")}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        overlayClassName={source === null ? "bg-transparent backdrop-blur-none" : undefined}
        closeClassName={
          source === null
            ? "top-[max(env(safe-area-inset-top),0.75rem)] right-[max(env(safe-area-inset-right),1rem)] grid size-12 place-items-center rounded-full bg-white! text-(--deep-ink)! opacity-100 [&_svg]:size-6"
            : undefined
        }
        className={
          source === null
            ? "safe-pad top-0 left-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col justify-end border-0 bg-transparent text-(--deep-ink) shadow-none data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:rounded-none"
            : "max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-3xl"
        }
      >
        {source === null ? (
          <div
            ref={onSourcePanel}
            className="mx-auto flex max-h-full w-full max-w-[28rem] flex-col gap-3 landscape:max-w-[72rem] landscape:gap-2"
          >
            <DialogTitle className="sr-only">{t("songs.add.title")}</DialogTitle>
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-title text-2xl leading-none landscape:text-3xl landscape:leading-none">
                {t("songs.add.source.question")}
              </h3>
              <button
                type="button"
                onClick={() => chooseSource("url")}
                className="min-h-11 shrink-0 rounded-lg text-sm font-bold underline underline-offset-4 outline-none focus-visible:ring-4 focus-visible:ring-focus"
              >
                {t("songs.add.tab.url")}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 landscape:grid-cols-4">
              {TILES.map(([value, Icon, hint], i) => (
                <button
                  key={value}
                  type="button"
                  aria-labelledby={`${id}-${value}-name`}
                  aria-describedby={`${id}-${value}-hint`}
                  onClick={() => chooseSource(value)}
                  className={cn(
                    "flex h-28 flex-col items-start justify-between rounded-3xl p-4 text-left outline-none focus-visible:ring-4 focus-visible:ring-focus landscape:h-[clamp(6.5rem,19dvh,9.5rem)]",
                    i === 0 ? "btn-deep" : "btn-light",
                    "rounded-3xl",
                  )}
                >
                  <Icon aria-hidden className="size-8" />
                  <span>
                    <span
                      id={`${id}-${value}-name`}
                      className="font-title block text-2xl leading-none"
                    >
                      {t(`songs.add.tab.${value}`)}
                    </span>
                    <span
                      id={`${id}-${value}-hint`}
                      className="block pt-1 text-sm leading-tight font-semibold"
                    >
                      {t(hint)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <DialogDescription className="text-sm font-semibold text-(--deep-ink)">
              {t("songs.add.source.promise")}
            </DialogDescription>
          </div>
        ) : (
          <DialogHeader className="flex-row items-center gap-2 space-y-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("common.back")}
              disabled={busy}
              onClick={() => setSource(null)}
              className="-ml-2 size-11 shrink-0 rounded-full focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6"
            >
              <ArrowLeft aria-hidden />
            </Button>
            <DialogTitle ref={headingRef} tabIndex={-1} className="outline-none">
              {t(`songs.add.heading.${source}`)}
            </DialogTitle>
          </DialogHeader>
        )}
        {/* Stays mounted in the first step: going back keeps files and a running analysis. */}
        <form
          onSubmit={(e) => void submit(e)}
          hidden={source === null}
          className="flex flex-col gap-4"
        >
          {kind === "file" && (
            <div className="flex flex-col gap-4">
              {useVideo && (
                <div className="flex flex-col gap-1">
                  <div className="flex min-h-11 items-center justify-between gap-3">
                    <Label htmlFor={`${id}-video-music`} className="text-base">
                      {t("songs.add.videoMusic.label")}
                    </Label>
                    <Switch
                      id={`${id}-video-music`}
                      checked={musicFromVideo}
                      onCheckedChange={(on) => {
                        setMusicFromVideo(on);
                        syncMusic({ fromVideo: on });
                      }}
                      disabled={busy}
                      aria-describedby={`${id}-video-music-hint`}
                    />
                  </div>
                  <p id={`${id}-video-music-hint`} className={HINT}>
                    {musicFromVideo
                      ? t("songs.add.videoMusic.hintOn")
                      : t("songs.add.videoMusic.hintOff")}
                  </p>
                </div>
              )}
              <div className="flex flex-col gap-2">
                {!videoMusic && (
                  <>
                    <Label htmlFor={`${id}-audio`} className="text-base">
                      {t("songs.add.audio.label")}
                    </Label>
                    <Input
                      id={`${id}-audio`}
                      type="file"
                      accept={AUDIO_ACCEPT}
                      aria-invalid={analysis.status === "error" ? true : undefined}
                      aria-describedby={`${id}-audio-msg`}
                      onChange={chooseAudio}
                      className={`${INPUT} h-auto min-h-11 py-2`}
                    />
                  </>
                )}
                <div id={`${id}-audio-msg`} aria-live="polite">
                  {analysis.status === "busy" && (
                    <p className={HINT}>
                      {videoMusic
                        ? t("songs.add.audio.readingVideo")
                        : t("songs.add.audio.analyzing")}
                    </p>
                  )}
                  {analysis.status === "error" && (
                    <p role="alert" className={FIELD_ERROR}>
                      {analysis.message}
                    </p>
                  )}
                  {analysis.status === "idle" && (
                    <p className={HINT}>
                      {videoMusic ? t("songs.add.audio.idleVideo") : t("songs.add.audio.idleFile")}
                    </p>
                  )}
                  {analysis.status === "done" && useVideo && !videoMusic && file && (
                    <p className={HINT}>{t("songs.add.audio.music", { name: file.name })}</p>
                  )}
                  {analysis.status === "done" && videoMusic && videoFile && (
                    <p className={HINT}>
                      {t("songs.add.audio.videoRead", { size: formatMb(videoFile.size) })}
                    </p>
                  )}
                </div>
              </div>
              {analysis.status === "done" && timing}
            </div>
          )}
          {kind === "url" && (
            <div className="flex flex-col gap-4">
              {linkField(
                t("songs.add.url.label"),
                "https://…",
                "url",
                t("songs.add.url.hint", { host: urlHost }),
              )}
              {timing}
            </div>
          )}
          {kind === "youtube" && (
            <div className="flex flex-col gap-4">
              {linkField(
                t("songs.add.youtube.label"),
                "https://youtu.be/…",
                "text",
                t("songs.add.youtube.hint"),
              )}
              {timing}
            </div>
          )}
          {kind === "spotify" && (
            <div className="flex flex-col gap-4">
              {linkField(
                t("songs.add.spotify.label"),
                "https://open.spotify.com/track/…",
                "text",
                t("songs.add.spotify.hint"),
              )}
              {(spotifyState === "disconnected" || spotifyState === "expired") && (
                <p role="status" className={HINT}>
                  {spotifyState === "expired"
                    ? t("songs.add.spotify.expired")
                    : t("songs.add.spotify.notConnected")}{" "}
                  {t("songs.add.spotify.connectHint")}
                </p>
              )}
              {timing}
            </div>
          )}

          {useVideo && (
            <VideoChoreoPanel
              bpm={bpmNum}
              difficulty={difficulty}
              onChange={setVideoResult}
              musicBeat={kind === "file" ? musicBeat : null}
              onBpmDetected={takeVideoBpm}
              onVideoFile={chooseVideoFile}
              musicFromVideo={kind === "file" && videoMusic}
              keepVideo={canKeepVideo && keepVideo}
              {...(createEstimator && { createEstimator })}
            />
          )}
          {canKeepVideo && (
            <div className="flex flex-col gap-1">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <Label htmlFor={`${id}-keep-video`} className="text-base">
                  {t("songs.add.keepVideo.label")}
                </Label>
                <Switch
                  id={`${id}-keep-video`}
                  checked={keepVideo}
                  onCheckedChange={setKeepVideo}
                  disabled={busy}
                  aria-invalid={keptVideoTooBig ? true : undefined}
                  aria-describedby={`${id}-keep-video-hint`}
                />
              </div>
              <div id={`${id}-keep-video-hint`} aria-live="polite">
                {keptVideoTooBig ? (
                  <p role="alert" className={FIELD_ERROR}>
                    {t("songs.add.keepVideo.tooBig", { max: formatMb(VIDEO_BEAT_MAX_BYTES) })}
                  </p>
                ) : (
                  <p className={HINT}>
                    {keepVideo
                      ? videoFile
                        ? t("songs.add.keepVideo.onSize", { size: formatMb(videoFile.size) })
                        : t("songs.add.keepVideo.on")
                      : t("songs.add.keepVideo.off")}
                  </p>
                )}
              </div>
            </div>
          )}
          {useImport && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-choreo-file`} className="text-base">
                {t("songs.add.import.label")}
              </Label>
              <Input
                id={`${id}-choreo-file`}
                type="file"
                accept="application/json,.json"
                aria-invalid={importError ? true : undefined}
                aria-describedby={`${id}-choreo-msg`}
                onChange={(e) => void chooseChoreo(e)}
                className={`${INPUT} h-auto min-h-11 py-2`}
              />
              <div id={`${id}-choreo-msg`} aria-live="polite">
                {importError && (
                  <p role="alert" className={FIELD_ERROR}>
                    {importError}
                  </p>
                )}
                {imported && (
                  <p className={HINT}>
                    {t.tn("songs.add.import.moves", imported.choreo.moves.length)}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-title`} className="text-base">
              {t("songs.add.field.title")}
            </Label>
            <Input
              id={`${id}-title`}
              value={title}
              maxLength={TITLE_MAX}
              required
              autoComplete="off"
              aria-invalid={showTitleError ? true : undefined}
              aria-describedby={showTitleError ? `${id}-title-err` : undefined}
              onChange={(e) => {
                edited.current.title = true;
                setTitle(e.target.value);
              }}
              onBlur={() => setTitleTouched(true)}
              className={INPUT}
            />
            {showTitleError && (
              <p id={`${id}-title-err`} className={FIELD_ERROR}>
                {errors.title}
              </p>
            )}
          </div>
          <details className="group rounded-2xl border border-input px-4">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-2xl text-base font-bold outline-none focus-visible:ring-4 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
              {t("songs.add.more")}
              <ChevronDown
                aria-hidden
                className="size-5 transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="flex flex-col gap-4 pt-1 pb-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-artist`} className="text-base">
                  {t("songs.add.field.artist")}
                </Label>
                <Input
                  id={`${id}-artist`}
                  value={artist}
                  maxLength={ARTIST_MAX}
                  autoComplete="off"
                  onChange={(e) => {
                    edited.current.artist = true;
                    setArtist(e.target.value);
                  }}
                  className={INPUT}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-difficulty`} className="text-base">
                  {t("songs.add.field.difficulty")}
                </Label>
                <select
                  id={`${id}-difficulty`}
                  value={difficulty}
                  aria-describedby={useVideo ? `${id}-difficulty-hint` : undefined}
                  onChange={(e) => {
                    edited.current.difficulty = true;
                    setDifficulty(Number(e.target.value) as Difficulty);
                  }}
                  className="h-11 rounded-xl border border-input bg-transparent px-3 text-base"
                >
                  <option value={1}>{t("songs.add.difficulty.1")}</option>
                  <option value={2}>{t("songs.add.difficulty.2")}</option>
                  <option value={3}>{t("songs.add.difficulty.3")}</option>
                </select>
                {useVideo && (
                  <p id={`${id}-difficulty-hint`} className={HINT}>
                    {t("songs.add.difficulty.videoHint")}
                  </p>
                )}
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-base font-medium">
                  {t("songs.add.choreo.legend")}
                </legend>
                <div
                  role="radiogroup"
                  aria-label={t("songs.add.choreo.legend")}
                  className="flex flex-col gap-2"
                >
                  {(
                    [
                      ["auto", "songs.add.choreo.auto"],
                      ["import", "songs.add.choreo.import"],
                      ["video", "songs.add.choreo.video"],
                    ] as const satisfies readonly (readonly [string, MessageKey])[]
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className="flex min-h-11 cursor-pointer items-center gap-3 text-base"
                    >
                      <input
                        type="radio"
                        name={`${id}-choreo`}
                        value={value}
                        checked={choreoMode === value}
                        onChange={() => chooseChoreoMode(value)}
                        className="size-5 accent-current"
                      />
                      {t(label)}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </details>
          {error && (
            <p role="alert" className={ERROR}>
              {error}
            </p>
          )}
          <DialogFooter className="sticky -bottom-6 z-10 -mx-6 -mb-6 gap-3 bg-popover px-6 pt-2 pb-5 sm:space-x-0">
            <Button type="submit" disabled={!canSubmit} className={BTN}>
              {t("songs.add.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
