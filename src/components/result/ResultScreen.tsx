import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { Clapperboard, Home, RotateCcw, Trophy } from "lucide-react";

import { Glint, HeartGem, StarGem } from "@/components/Gems";
import { LevelBars } from "@/components/PlayerDisplay";
import { Button } from "@/components/ui/button";
import { ChromeStar } from "@/components/Y2KIcons";
import { unlockAudio } from "@/lib/audio/unlock";
import { getLastRun } from "@/lib/game/session";
import { localeOf, useT, type MessageKey } from "@/lib/i18n";
import { rankTitle } from "@/lib/scoring";
import type { GameResult, Rating } from "@/lib/types";
import { CONFETTI, GOLD, PLAYER_MOTION, RATING_COLORS, RESULT, SCRIM, SPRING } from "@/theme";

const RATINGS: Rating[] = ["PERFECT", "SUPER", "GOOD", "OK", "X"];
/** Spoken names where the short label would be unclear. */
const SPOKEN: Partial<Record<Rating, MessageKey>> = { X: "shell.result.missed" };
const BTN =
  "pixel-key h-12 gap-2 rounded-xl px-5 text-lg font-bold focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-5";

const fmt = (n: number) => Math.round(n).toLocaleString(localeOf());

/**
 * Final result: rank, score counting up, stars popping in one by one, ratings, longest combo and
 * a "new highscore" badge. 5 stars or megastar add one burst of confetti. With reduced motion
 * everything is shown at once and there is no confetti.
 */
export function ResultScreen({ result: r }: { result: GameResult }) {
  const t = useT();
  const reduce = useReducedMotion() ?? false;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Cue for screen readers (and keyboard users) after the route change from the game.
  useEffect(() => headingRef.current?.focus(), []);
  const party = !reduce && (r.stars >= 5 || r.mega);
  const starsLabel = r.mega ? t("shell.result.mega") : t("shell.stars.label", { count: r.stars });
  return (
    <main className="safe-pad flex min-h-0 flex-1 flex-col items-center justify-center">
      {party && <Confetti />}
      {/* The player again, now showing the result. */}
      <div className="device-case mr-4 mb-4 flex min-h-0 w-full max-w-[30rem] flex-1 flex-col justify-evenly gap-3 overflow-y-auto rounded-[clamp(2.5rem,17vw,4.5rem)] px-5 py-6 text-center landscape:grid landscape:max-h-[40rem] landscape:max-w-[64rem] landscape:grid-cols-2 landscape:content-center landscape:items-center landscape:gap-x-5 landscape:rounded-[2.5rem] landscape:py-4">
        <section
          className="flex flex-col items-center gap-3 landscape:gap-2"
          aria-label={t("shell.result.score")}
        >
          <p className="font-title jelly-ink line-clamp-2 text-2xl leading-tight break-words [text-shadow:0_2px_0_white] landscape:line-clamp-1 landscape:text-xl">
            {r.songTitle ?? "DanceBeat"}
          </p>
          <div className="relative w-full">
            <div className="chrome-trim well rounded-[1.4rem] p-2.5">
              <div className="lcd flex flex-col items-center gap-2 rounded-2xl px-3 py-3 landscape:gap-1 landscape:py-2">
                <div aria-hidden className="flex w-full items-center justify-between text-xs">
                  <LevelBars />
                  <span className="lcd-blink">♥</span>
                  <span className="tracking-[-0.1em]">▮▮▮▯</span>
                </div>
                <h1
                  ref={headingRef}
                  tabIndex={-1}
                  className="flex items-center justify-center gap-2 text-2xl leading-tight font-bold outline-none"
                >
                  <span aria-hidden className="lcd-note">
                    ♫
                  </span>
                  <span className="lcd-type">{rankTitle(r.stars, r.mega)}</span>
                  <span
                    aria-hidden
                    className="lcd-note"
                    style={{ animationDelay: `-${PLAYER_MOTION.noteDelay}s` }}
                  >
                    ♫
                  </span>
                </h1>
                <p className="w-full text-6xl leading-none font-bold tabular-nums landscape:text-5xl">
                  <span className="sr-only" data-testid="result-score">
                    {t("shell.result.points", { score: fmt(r.score) })}
                  </span>
                  <ScoreCounter score={r.score} reduce={reduce} />
                </p>
                <div role="img" aria-label={starsLabel} className="flex items-center gap-1">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <PopStar key={i} index={i} on={i < r.stars} reduce={reduce} />
                  ))}
                  <PopStar index={5} on={r.mega} reduce={reduce} mega />
                </div>
                {r.newHighscore && (
                  <motion.p
                    data-testid="new-highscore"
                    className="flex items-center gap-2 rounded-lg px-3 py-0.5 text-lg font-bold uppercase"
                    style={{ background: GOLD, color: SCRIM.ink }}
                    initial={reduce ? false : { scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ ...SPRING, delay: reduce ? 0 : RESULT.countUpSeconds }}
                  >
                    <Trophy aria-hidden className="size-5" />
                    {t("shell.result.newHighscore")}
                  </motion.p>
                )}
              </div>
            </div>
            <HeartGem className="absolute -right-4 -bottom-4 w-14 rotate-12 drop-shadow-md" />
            <StarGem className="absolute -top-5 -left-4 w-11 -rotate-12 drop-shadow-md" />
            <Glint className="absolute -top-5 right-4 w-8" />
            <Glint className="absolute -bottom-4 left-6 w-6" delay={PLAYER_MOTION.glintStep} />
          </div>
        </section>
        <section
          className="flex flex-col items-center gap-4 landscape:gap-3"
          aria-label={t("shell.result.details")}
        >
          <dl className="grid w-full grid-cols-5 gap-1.5 rounded-2xl bg-(--jelly-ink-base) p-3 text-base text-white shadow-[0_0_0_3px_white]">
            {RATINGS.map((k) => {
              const spoken = SPOKEN[k];
              return (
                <div key={k} className="flex min-w-0 flex-col">
                  <dt
                    className="flex flex-col items-center gap-1 text-[0.7rem] font-bold"
                    style={{ color: RATING_COLORS[k] }}
                  >
                    {spoken ? (
                      <>
                        <span aria-hidden>{k}</span>
                        <span className="sr-only">{t(spoken)}</span>
                      </>
                    ) : (
                      k
                    )}
                  </dt>
                  <dd className="font-pixel text-2xl font-bold tabular-nums">{r.counts[k]}</dd>
                </div>
              );
            })}
          </dl>
          <p className="jelly-ink text-lg font-bold">
            {t("shell.result.maxCombo")} <span className="tabular-nums">{r.maxCombo}</span>
          </p>
          {getLastRun(r.songId) && (
            <Button
              asChild
              size="lg"
              className="candy h-14 w-full gap-2 rounded-2xl text-xl font-bold focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6"
            >
              <Link to="/replay/$songId" params={{ songId: r.songId }} onClick={unlockAudio}>
                <Clapperboard aria-hidden />
                {t("replay.open")}
              </Link>
            </Button>
          )}
          <div className="flex flex-wrap justify-center gap-4 pb-2">
            <Button asChild size="lg" variant="ghost" className={BTN}>
              <Link to="/setup/$songId" params={{ songId: r.songId }}>
                <RotateCcw aria-hidden />
                {t("shell.result.again")}
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className={BTN}>
              <Link to="/">
                <Home aria-hidden />
                {t("shell.result.other")}
              </Link>
            </Button>
          </div>
        </section>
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
