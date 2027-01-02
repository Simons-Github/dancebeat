import { Star } from "lucide-react";

import { comboMultiplier, MEGA_THRESHOLD, STAR_THRESHOLDS } from "@/lib/scoring";
import { GOLD, GOLD_DEEP, ICON_OFF } from "@/theme";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Score, combo and star bar (5 stars plus the golden mega step). Ink directly on the page; over
 * the camera picture on an opaque white label, readable on any picture and without a blur next to
 * the pose model. Renders once per judged move.
 */
export function Hud({
  score,
  combo,
  stars,
  mega,
  ratio,
  onCamera,
}: {
  score: number;
  combo: number;
  stars: number;
  mega: boolean;
  ratio: number;
  onCamera: boolean;
}) {
  const t = useT();
  const mult = comboMultiplier(combo);
  const progress = Math.min(1, ratio / MEGA_THRESHOLD);
  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 text-(--deep-ink) landscape:flex",
        onCamera && "rounded-3xl bg-white px-4 py-1.5",
      )}
    >
      <div className="flex items-baseline gap-2 landscape:min-w-[5.5rem]">
        <span className="sr-only">{t("shell.hud.points")}</span>
        <span
          className="font-title text-5xl leading-none tabular-nums landscape:text-4xl"
          data-testid="score"
        >
          {score.toLocaleString(t.locale)}
        </span>
      </div>
      <div className="flex items-baseline gap-1.5" aria-label={t("shell.hud.combo", { combo })}>
        <span className="text-xl font-extrabold tabular-nums" data-testid="combo">
          {combo}
        </span>
        <span className="text-sm font-bold">{t("shell.hud.comboLabel")}</span>
        {mult > 1 && <span className="text-sm font-bold">×{mult}</span>}
      </div>
      <div
        className="col-span-2 flex items-center gap-3 landscape:flex-col landscape:items-stretch landscape:gap-1"
        role="img"
        aria-label={mega ? t("shell.hud.mega") : t("shell.stars.label", { count: stars })}
      >
        <div className="flex items-center gap-0.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Star
              key={i}
              aria-hidden
              className="size-4"
              fill={i < stars ? "currentColor" : "transparent"}
              color={i < stars ? "currentColor" : ICON_OFF}
            />
          ))}
          <Star
            aria-hidden
            className="ml-1 size-5"
            fill={mega ? GOLD : "transparent"}
            color={mega ? "currentColor" : ICON_OFF}
          />
        </div>
        <div className="relative h-1.5 min-w-0 flex-1 landscape:flex-none overflow-hidden rounded-full bg-black/20">
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${progress * 100}%`, background: mega ? GOLD_DEEP : "currentColor" }}
          />
          {STAR_THRESHOLDS.map((t) => (
            <span
              key={t}
              aria-hidden
              className="absolute inset-y-0 w-px bg-white/70"
              style={{ left: `${(t / MEGA_THRESHOLD) * 100}%` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
