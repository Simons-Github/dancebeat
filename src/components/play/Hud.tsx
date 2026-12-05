import { Star } from "lucide-react";

import { comboMultiplier, MEGA_THRESHOLD, STAR_THRESHOLDS } from "@/lib/scoring";
import { GOLD, GOLD_DEEP, ICON_OFF } from "@/theme";
import { useT } from "@/lib/i18n";

/**
 * Score, combo and star bar (5 stars plus the golden mega step) on one opaque pixel display:
 * readable on any camera picture and without a blur next to the pose model. Renders once per
 * judged move.
 */
export function Hud({
  score,
  combo,
  stars,
  mega,
  ratio,
}: {
  score: number;
  combo: number;
  stars: number;
  mega: boolean;
  ratio: number;
}) {
  const t = useT();
  const mult = comboMultiplier(combo);
  const progress = Math.min(1, ratio / MEGA_THRESHOLD);
  return (
    <div className="lcd flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl px-3 py-1.5">
      <div className="flex items-baseline gap-2">
        <span className="sr-only">{t("shell.hud.points")}</span>
        <span className="text-3xl leading-none font-bold tabular-nums" data-testid="score">
          {score.toLocaleString(t.locale)}
        </span>
      </div>
      <div
        className="flex items-baseline gap-1.5 uppercase"
        aria-label={t("shell.hud.combo", { combo })}
      >
        <span className="text-lg font-bold tabular-nums" data-testid="combo">
          {combo}
        </span>
        <span className="text-sm font-medium">{t("shell.hud.comboLabel")}</span>
        {mult > 1 && <span className="text-sm font-bold">×{mult}</span>}
      </div>
      <div
        className="flex flex-col gap-1"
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
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-black/20">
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
