import { Star } from "lucide-react";

import { comboMultiplier, MEGA_THRESHOLD, STAR_THRESHOLDS } from "@/lib/scoring";
import { GOLD, GOLD_DEEP, ICON_OFF } from "@/theme";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Score, star bar (5 stars plus the golden mega step) and, unless `combo` is null, the combo. Ink directly on the page; over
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
  /** Null: shown elsewhere (ComboCount). */
  combo: number | null;
  stars: number;
  mega: boolean;
  ratio: number;
  onCamera: boolean;
}) {
  const t = useT();
  const mult = comboMultiplier(combo ?? 0);
  const progress = Math.min(1, ratio / MEGA_THRESHOLD);
  return (
    <div
      className={cn(
        "grid min-w-0 items-center gap-x-4 gap-y-0.5 text-(--deep-ink) landscape:flex",
        combo === null
          ? "grid-cols-[auto_1fr] landscape:flex-col landscape:items-stretch landscape:gap-1"
          : "grid-cols-[1fr_auto]",
        onCamera && "rounded-3xl bg-white px-4 py-1.5",
      )}
    >
      <div className="flex items-baseline gap-2 landscape:min-w-[5.5rem]">
        <span className="sr-only">{t("shell.hud.points")}</span>
        <span
          className={cn(
            "font-title text-5xl leading-none tabular-nums",
            combo === null ? "landscape:text-[clamp(2.25rem,9dvh,4.5rem)]" : "landscape:text-4xl",
          )}
          data-testid="score"
        >
          {score.toLocaleString(t.locale)}
        </span>
      </div>
      {combo !== null && (
        <div className="flex items-baseline gap-1.5" aria-label={t("shell.hud.combo", { combo })}>
          <span className="text-xl font-extrabold tabular-nums" data-testid="combo">
            {combo}
          </span>
          <span className="text-sm font-bold">{t("shell.hud.comboLabel")}</span>
          {mult > 1 && <span className="text-sm font-bold">×{mult}</span>}
        </div>
      )}
      <div
        className={cn(
          "flex landscape:flex-col landscape:items-stretch landscape:gap-1",
          combo === null ? "flex-col items-stretch gap-1" : "col-span-2 items-center gap-3",
        )}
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
        <div
          className={cn(
            "relative h-1.5 min-w-0 overflow-hidden rounded-full bg-black/20",
            combo !== null && "flex-1 landscape:flex-none",
          )}
        >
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
