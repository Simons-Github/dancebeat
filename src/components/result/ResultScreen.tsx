import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { Clapperboard, Home, ImageDown, Play, RotateCcw, Trophy } from "lucide-react";
import { toast } from "sonner";

import { SculptureView } from "@/components/sculpture/SculptureView";
import { Button } from "@/components/ui/button";
import { ChromeStar } from "@/components/Y2KIcons";
import { useFreeArea } from "@/hooks/useFreeArea";
import { useSongTheme } from "@/hooks/useSongTheme";
import { unlockAudio } from "@/lib/audio/unlock";
import { getLastDance, getLastRun } from "@/lib/game/session";
import { localeOf, useT, type MessageKey } from "@/lib/i18n";
import { rankTitle } from "@/lib/scoring";
import { sceneOf } from "@/lib/sculpture/palette";
import { SECTION_MS } from "@/lib/sculpture/section";
import type { Insets, SculptureStage } from "@/lib/sculpture/stage";
import type { GameResult, Rating } from "@/lib/types";
import { CONFETTI, GOLD, RESULT, SPRING } from "@/theme";

const RATINGS: Rating[] = ["PERFECT", "SUPER", "GOOD", "OK", "X"];
/** Spoken names where the short label would be unclear. */
const SPOKEN: Partial<Record<Rating, MessageKey>> = { X: "shell.result.missed" };
/** Height of the song title over the sculpture. */
const TITLE_PX = 60;
/** Width of a digit of the big score, as a share of its size. */
const DIGIT = 0.5;
/** Between the puddle under the sculpture and what follows. */
const MARGIN_PX = 14;

const betweenPanels = (root: DOMRect, panel: DOMRect): Insets => {
  // In landscape the panel stands left and right of the sculpture.
  const beside = root.width > root.height;
  return {
    left: 0,
    right: 0,
    // Upright the sculpture grows out of the lower half of the number.
    top: beside ? TITLE_PX : TITLE_PX + 0.13 * root.height,
    bottom: beside ? MARGIN_PX : root.bottom - panel.top + MARGIN_PX,
  };
};

const fmt = (n: number) => Math.round(n).toLocaleString(localeOf());

/**
 * Final result: the score counting up as big as the screen, in front of it the dance as a sculpture
 * of chrome that can be turned, and around it rank, stars popping in one by one, ratings, longest combo and a "new highscore" badge.
 * 5 stars or megastar add one burst of confetti. With reduced motion everything is shown at once
 * and there is no confetti. Without a sculpture (song without 3D poses) the page is the same.
 */
export function ResultScreen({ result: r }: { result: GameResult }) {
  const t = useT();
  const reduce = useReducedMotion() ?? false;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Cue for screen readers (and keyboard users) after the route change from the game.
  useEffect(() => headingRef.current?.focus(), []);
  const { theme } = useSongTheme();
  const [danced] = useState(() => getLastDance(r.songId));
  const [noStage, setNoStage] = useState(false);
  const stageRef = useRef<SculptureStage | null>(null);
  const scene =
    danced?.dance.scene ?? sceneOf({ accentColor: theme.accent, secondaryColor: theme.secondary });
  const sculpture = danced && !noStage ? danced : null;

  const rootRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const free = useFreeArea(rootRef, panelRef, betweenPanels);
  const atEnd = useCallback(() => danced?.section.toMs ?? 0, [danced]);
  const onFailed = useCallback(() => setNoStage(true), []);
  const onStage = useCallback((s: SculptureStage | null) => void (stageRef.current = s), []);

  const poster = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      const { posterOf, savePoster } = await import("@/lib/sculpture/poster");
      const title = r.songTitle ?? "DanceBeat";
      const blob = await posterOf(stage, {
        page: scene.page,
        title,
        points: t("shell.result.points", { score: fmt(r.score) }),
      });
      await savePoster(blob, title);
    } catch {
      toast.error(t("shell.result.posterFailed"));
    }
  };

  const party = !reduce && (r.stars >= 5 || r.mega);
  const starsLabel = r.mega ? t("shell.result.mega") : t("shell.stars.label", { count: r.stars });
  const pill =
    "h-13 min-w-0 flex-1 rounded-full gap-2 px-3 text-xl landscape:h-11 landscape:text-lg font-title focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5";
  const plain =
    "h-11 gap-1.5 rounded-full px-2 text-base landscape:px-1 landscape:text-sm landscape:[&_svg]:size-4 font-bold text-(--deep-ink) hover:bg-white/40 hover:text-(--deep-ink) focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5";
  return (
    <main
      ref={rootRef}
      style={{ "--page": scene.page } as CSSProperties}
      className="absolute inset-0 stage-page overflow-hidden text-(--deep-ink)"
    >
      {party && <Confetti />}
      {/* The score is the poster: as wide as the screen, behind the sculpture. */}
      <div
        aria-hidden
        className="absolute inset-x-4 top-[calc(env(safe-area-inset-top)+4.25rem)] h-[22%] [container-type:size] landscape:inset-x-[max(env(safe-area-inset-left),1.5rem)] landscape:top-14 landscape:h-[36%] landscape:[@media(min-height:600px)]:h-[46%]"
      >
        <p
          className="font-title text-center leading-[0.86] whitespace-nowrap text-(--wall) tabular-nums"
          style={{
            fontSize: `min(${100 / (Math.max(4, fmt(r.score).length) * DIGIT)}cqw, 112cqh)`,
          }}
        >
          <ScoreCounter score={r.score} reduce={reduce} />
        </p>
      </div>
      {sculpture && (
        <SculptureView
          mode="result"
          dance={sculpture.dance}
          quality={sculpture.quality}
          section={sculpture.section}
          timeMs={atEnd}
          label={t("shell.result.sculpture")}
          free={free}
          onFailed={onFailed}
          onStage={onStage}
          className="absolute inset-0"
        />
      )}
      <div className="safe-pad pointer-events-none relative flex h-full flex-col justify-end">
        <p className="font-title absolute top-[max(env(safe-area-inset-top),1.25rem)] left-[max(env(safe-area-inset-left),1.25rem)] line-clamp-1 max-w-[80%] text-2xl leading-tight landscape:max-w-[45%]">
          {r.songTitle ?? "DanceBeat"}
        </p>
        <motion.div
          // Opacity only: the heading takes the focus at once.
          initial={sculpture && !reduce ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ delay: RESULT.panelDelaySeconds, duration: 0.35 }}
          ref={panelRef}
          className="pointer-events-auto flex w-full max-w-[28rem] flex-col gap-3 self-center landscape:pointer-events-none landscape:max-w-none landscape:flex-row landscape:items-end landscape:justify-between landscape:gap-4 landscape:*:pointer-events-auto"
        >
          <section
            className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1 landscape:flex-col landscape:items-start landscape:justify-end"
            aria-label={t("shell.result.score")}
          >
            {r.demo && (
              <p className="basis-full landscape:basis-auto">
                <span className="inline-block rounded-full bg-(--deep-ink) px-4 py-1 text-base font-bold text-white">
                  {t("shell.demo.badge")}
                </span>
              </p>
            )}
            {r.newHighscore && (
              <motion.p
                data-testid="new-highscore"
                className="flex items-center gap-2 rounded-full bg-(--deep-ink) px-4 py-1 text-base font-bold"
                style={{ color: GOLD }}
                initial={reduce ? false : { scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...SPRING, delay: reduce ? 0 : RESULT.countUpSeconds }}
              >
                <Trophy aria-hidden className="size-5" />
                {t("shell.result.newHighscore")}
              </motion.p>
            )}
            <div className="min-w-0">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-title text-5xl leading-none outline-none landscape:text-[clamp(2.25rem,8dvh,4rem)] landscape:leading-none"
              >
                {rankTitle(r.stars, r.mega)}
              </h1>
              {/* The sculpture may cover digits of the big number: here it is in full. */}
              <motion.p
                data-testid="result-score"
                className="font-title text-2xl leading-tight tabular-nums"
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: reduce ? 0 : RESULT.countUpSeconds, duration: 0.3 }}
              >
                {t("shell.result.points", { score: fmt(r.score) })}
              </motion.p>
            </div>
            <div role="img" aria-label={starsLabel} className="flex items-center gap-0.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <PopStar key={i} index={i} on={i < r.stars} reduce={reduce} />
              ))}
              {r.mega && <PopStar index={5} on reduce={reduce} mega />}
            </div>
          </section>
          <div className="flex flex-col gap-3 landscape:w-[clamp(17rem,30vw,24rem)] landscape:shrink-0 landscape:gap-2">
            <section className="flex flex-col gap-1.5" aria-label={t("shell.result.details")}>
              <div aria-hidden className="flex h-4 gap-1 overflow-hidden rounded-full">
                {RATINGS.map(
                  (k) =>
                    r.counts[k] > 0 && (
                      <span
                        key={k}
                        style={{ flexGrow: r.counts[k], background: RESULT.shades[k] }}
                      />
                    ),
                )}
              </div>
              <dl className="grid w-full grid-cols-5 gap-1 text-center">
                {RATINGS.map((k) => {
                  const spoken = SPOKEN[k];
                  return (
                    <div key={k} className="flex min-w-0 flex-col-reverse">
                      <dt className="text-xs font-bold">
                        {spoken ? (
                          <>
                            <span aria-hidden>{k}</span>
                            <span className="sr-only">{t(spoken)}</span>
                          </>
                        ) : (
                          k
                        )}
                      </dt>
                      <dd className="font-title flex items-center justify-center gap-1 text-2xl leading-none tabular-nums">
                        <span
                          aria-hidden
                          className="size-2.5 rounded-full"
                          style={{ background: RESULT.shades[k] }}
                        />
                        {r.counts[k]}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <p className="text-center text-sm leading-snug font-bold">
                {t("shell.result.maxCombo")} <span className="tabular-nums">{r.maxCombo}</span>
                {sculpture && (
                  <span className="block font-semibold [@media(max-height:500px)]:hidden">
                    {t(
                      r.demo
                        ? "shell.demo.sculpture"
                        : sculpture.section.toMs - sculpture.section.fromMs < SECTION_MS
                          ? "shell.result.sculptureAll"
                          : "shell.result.sculptureBest",
                      { seconds: SECTION_MS / 1000 },
                    )}
                  </span>
                )}
              </p>
            </section>
            <div className="flex gap-3">
              <Button asChild variant={r.demo ? "deep" : "light"} className={pill}>
                <Link to="/setup/$songId" params={{ songId: r.songId }}>
                  {r.demo ? <Play aria-hidden /> : <RotateCcw aria-hidden />}
                  {t(r.demo ? "shell.demo.tryIt" : "shell.result.again")}
                </Link>
              </Button>
              {sculpture && (
                <Button
                  variant={r.demo ? "light" : "deep"}
                  onClick={() => void poster()}
                  className={pill}
                >
                  <ImageDown aria-hidden />
                  {t("shell.result.poster")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-x-1">
              {getLastRun(r.songId) && (
                <Button asChild variant="ghost" className={plain}>
                  <Link to="/replay/$songId" params={{ songId: r.songId }} onClick={unlockAudio}>
                    <Clapperboard aria-hidden />
                    {t("replay.open")}
                  </Link>
                </Button>
              )}
              <Button asChild variant="ghost" className={plain}>
                <Link to="/">
                  <Home aria-hidden />
                  {t("shell.result.other")}
                </Link>
              </Button>
            </div>
          </div>
        </motion.div>
      </div>
    </main>
  );
}

/** Counts from 0 to the score on a motion value (no React render per frame). */
function ScoreCounter({ score, reduce }: { score: number; reduce: boolean }) {
  const value = useMotionValue(reduce ? score : 0);
  const text = useTransform(value, fmt);
  useEffect(() => {
    if (reduce) {
      value.set(score);
      return;
    }
    const controls = animate(value, score, {
      duration: RESULT.countUpSeconds,
      ease: RESULT.countUpEase,
    });
    return () => controls.stop();
  }, [value, score, reduce]);
  return (
    <motion.span aria-hidden data-testid="result-score-visual">
      {text}
    </motion.span>
  );
}

function PopStar({
  index,
  on,
  reduce,
  mega = false,
}: {
  index: number;
  on: boolean;
  reduce: boolean;
  mega?: boolean;
}) {
  return (
    <motion.span
      aria-hidden
      className={mega ? "ml-2" : undefined}
      initial={reduce ? false : { scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{
        ...SPRING,
        delay: reduce ? 0 : RESULT.starDelaySeconds + index * RESULT.starStaggerSeconds,
      }}
    >
      <span data-on={on} className="block">
        <ChromeStar
          variant={on ? (mega ? "gold" : "chrome") : "off"}
          className={mega ? "size-12 landscape:size-10" : "size-9 landscape:size-8"}
        />
      </span>
    </motion.span>
  );
}

/** Deterministic pseudo-random number in [0, 1) per piece (keeps render pure). */
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** One burst of falling DOM pieces; decorative only. */
function Confetti() {
  return (
    <div
      aria-hidden
      data-testid="confetti"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      {Array.from({ length: CONFETTI.count }, (_, i) => {
        const color = CONFETTI.colors[i % CONFETTI.colors.length];
        const drift = (rand(i, 3) - 0.5) * CONFETTI.driftVw;
        return (
          <motion.span
            key={i}
            className="absolute top-0 block rounded-sm"
            style={{
              left: `${rand(i, 1) * 100}%`,
              width: CONFETTI.sizePx,
              height: CONFETTI.sizePx * (CONFETTI.minAspect + rand(i, 2)),
              background: color,
            }}
            initial={{ y: `${CONFETTI.startVh}vh`, x: 0, rotate: 0 }}
            animate={{
              y: `${CONFETTI.endVh}vh`,
              x: `${drift}vw`,
              rotate: 360 * (1 + rand(i, 4) * (CONFETTI.maxTurns - 1)),
            }}
            transition={{
              duration: CONFETTI.fallSeconds * (1 + (rand(i, 5) - 0.5) * CONFETTI.durationJitter),
              delay: rand(i, 6) * CONFETTI.delaySpreadSeconds,
              ease: CONFETTI.ease,
            }}
          />
        );
      })}
    </div>
  );
}
