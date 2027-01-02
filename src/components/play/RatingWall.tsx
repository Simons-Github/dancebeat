import { AnimatePresence, motion } from "framer-motion";

import type { Judgement } from "@/hooks/useScoring";
import { popupContent } from "@/lib/game/popup";
import { cn } from "@/lib/utils";
import { POPUP } from "@/theme";

/** Width of a capital letter of the rating, as a share of its size. */
const LETTER = 0.5;

/**
 * The rating on the 3D stage: a word as wide as the screen that flashes up behind the dancer, so
 * it reads from three metres away and never covers the steps. Put it before the 3D scene, right
 * after TitleWall: a gold move that was hit lights up the title in chrome, and as long as that
 * shines the ratings are only read out. Two words behind the dancer could not be read.
 */
export function RatingWall({
  judgement,
  className,
}: {
  judgement: Judgement | null;
  /** Edges of the free part. */
  className?: string;
}) {
  const text = judgement ? popupContent(judgement).text : "";
  const byTitle = judgement !== null && judgement.gold && !["X", "OK"].includes(judgement.rating);
  return (
    <div
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute transition-opacity delay-500 duration-200 [container-type:size]",
        "[[data-title-wall=gold]+&]:opacity-0 [[data-title-wall=gold]+&]:delay-0 [[data-title-wall=gold]+&]:duration-0",
        className,
      )}
    >
      <AnimatePresence>
        {judgement && (
          <motion.p
            key={judgement.id}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: [0, 1, 1, 0], scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: POPUP.wallSeconds, times: [0, 0.08, 0.7, 1], ease: "easeOut" }}
            data-rating-wall={judgement.rating}
            className={cn(
              "font-title absolute inset-x-0 text-center leading-[0.86] whitespace-nowrap",
              judgement.rating === "PERFECT" ? "text-white" : "text-(--wall)",
              byTitle && "sr-only",
            )}
            style={{ fontSize: `min(${100 / (Math.max(4, text.length) * LETTER)}cqw, 100cqh)` }}
          >
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
