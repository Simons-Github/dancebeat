import { AnimatePresence, motion } from "framer-motion";

import type { Judgement } from "@/hooks/useScoring";
import { popupContent } from "@/lib/game/popup";
import { POPUP } from "@/theme";

/**
 * Large rating lettering that rises and fades. Keyed by the judgement id, so every move gets a
 * fresh popup. With reduced motion only the opacity changes (MotionConfig in AppShell).
 */
export function RatingPopup({ judgement }: { judgement: Judgement | null }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 top-[7%] flex justify-center landscape:right-[60%]"
    >
      <AnimatePresence>
        {judgement && (
          <motion.div
            key={judgement.id}
            initial={{ opacity: 0, y: 0, scale: 0.85 }}
            animate={{ opacity: [0, 1, 1, 0], y: `-${POPUP.riseVh}vh`, scale: 1 }}
            transition={{ duration: POPUP.seconds, times: [0, 0.15, 0.7, 1], ease: "easeOut" }}
            className="font-title text-outline absolute text-7xl landscape:text-6xl"
            style={{ color: popupContent(judgement).color }}
          >
            {popupContent(judgement).text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
