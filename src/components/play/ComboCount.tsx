import { useT } from "@/lib/i18n";
import { comboMultiplier } from "@/lib/scoring";
import { cn } from "@/lib/utils";

/** The combo on the 3D stage: a number to read while dancing. Hidden until there is one. */
export function ComboCount({ combo, className }: { combo: number; className?: string }) {
  const t = useT();
  const mult = comboMultiplier(combo);
  if (combo < 2) return null;
  return (
    <div
      role="img"
      aria-label={t("shell.hud.combo", { combo })}
      className={cn(
        "font-title pointer-events-none absolute flex flex-col leading-none",
        className,
      )}
    >
      <span
        data-testid="combo"
        className="text-7xl leading-[0.85] tabular-nums landscape:text-[clamp(3.5rem,18dvh,9rem)] landscape:leading-[0.85]"
      >
        {combo}
      </span>
      <span className="text-xl landscape:text-[clamp(1.125rem,4dvh,1.875rem)]">
        {t("shell.hud.comboLabel")}
        {mult > 1 && ` ×${mult}`}
      </span>
    </div>
  );
}
