import { cn } from "@/lib/utils";
import { GEM } from "@/theme";

/* Rhinestones on the player: pure decoration, tinted in the song color. */

const FILL = "color-mix(in srgb, var(--song) 75%, white)";

export function HeartGem({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 90" className={cn("pointer-events-none", className)}>
      <path
        d="M50 86C20 62 4 46 4 27 4 12 15 4 27 4c10 0 19 6 23 15C54 10 63 4 73 4c12 0 23 8 23 23 0 19-16 35-46 59z"
        style={{ fill: FILL }}
        stroke={GEM.setting}
        strokeWidth="7"
      />
      <path
        d="M50 19L36 36 50 86 64 36zM4 27l32 9M96 27l-32 9M27 4l9 32M73 4l-9 32"
        fill="none"
        stroke="white"
        strokeWidth="1.5"
        opacity="0.7"
      />
      <path d="M36 36L27 8 12 24z" fill="white" opacity="0.65" />
    </svg>
  );
}

export function StarGem({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={cn("pointer-events-none", className)}>
      <path
        d="M50 4l13 31 33 3-25 22 8 34-29-18-29 18 8-34L4 38l33-3z"
        style={{ fill: "color-mix(in srgb, var(--song) 55%, white)" }}
        stroke={GEM.setting}
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path d="M50 4v90M4 38l67 56M96 38L29 94" stroke="white" strokeWidth="1.5" opacity="0.6" />
      <path d="M50 14L40 40 18 40z" fill="white" opacity="0.65" />
    </svg>
  );
}

/** Four-pointed glint that twinkles; `delay` staggers several of them. */
export function Glint({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 40 40"
      className={cn("gem-twinkle pointer-events-none", className)}
      style={{ animationDelay: `${delay}s` }}
    >
      <path
        d="M20 0Q22 17 40 20 22 23 20 40 18 23 0 20 18 17 20 0z"
        fill="white"
        stroke={GEM.glint}
        strokeWidth="1"
      />
    </svg>
  );
}
