import type { Ref } from "react";

import { PIKTO } from "@/lib/game/pikto";
import { GAME } from "@/theme";
import { useT } from "@/lib/i18n";

/**
 * Rounded, translucent bar with a triangle as target marker, as tall as the screen allows. Bar and marker are static DOM; the
 * pictograms are drawn on the canvas by the game loop.
 */
export function PiktoBar({
  canvasRef,
  goldSoon,
}: {
  canvasRef: Ref<HTMLCanvasElement>;
  goldSoon: boolean;
}) {
  const t = useT();
  return (
    <div className="relative">
      <div
        className="relative h-28 overflow-hidden rounded-[2rem] landscape:h-[clamp(4.5rem,17dvh,8.5rem)]"
        style={{ background: GAME.piktoBar }}
      >
        <canvas ref={canvasRef} aria-hidden className="absolute inset-0 size-full" />
      </div>
      {/* Target marker: a small triangle under the bar. */}
      <div
        aria-hidden
        className="absolute -bottom-2.5 size-0 -translate-x-1/2 border-x-[10px] border-b-[12px] border-x-transparent border-b-white drop-shadow-[0_0_2px_var(--deep-ink)]"
        style={{ left: `${PIKTO.markerX * 100}%` }}
      />
      {goldSoon && (
        <p className="font-title text-outline absolute -bottom-9 right-4 text-xl text-gold">
          {t("shell.pikto.goldMove")}
        </p>
      )}
    </div>
  );
}
