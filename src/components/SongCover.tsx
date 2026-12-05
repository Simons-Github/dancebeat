import type { CSSProperties } from "react";

import type { Song } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DISC_HOLO } from "@/theme";

const HOLO = `conic-gradient(from 20deg, ${DISC_HOLO.join(", ")})`;

/**
 * Generated cover: a holographic disc in a dark well, tinted in the song colors, with a clear
 * center. Fills the smaller side of its box. `spinning`: the selected disc turns (speed per motion
 * level, still with reduced motion).
 */
export function SongCover({ song, spinning = false }: { song: Song; spinning?: boolean }) {
  const { accentColor, secondaryColor } = song.choreo;
  return (
    <div
      aria-hidden
      className="relative size-full [container-type:size]"
      style={{ "--song": accentColor, "--song-2": secondaryColor } as CSSProperties}
    >
      <div className="absolute inset-0 m-auto size-[min(100cqw,100cqh)] rounded-full bg-[color-mix(in_srgb,var(--song)_45%,var(--jelly-ink-base))] p-[4%] shadow-[inset_0_0.2rem_0.6rem_rgb(0_0_0/0.5)]">
        <div
          className={cn("relative size-full rounded-full", spinning && "animate-disc")}
          style={{ backgroundImage: HOLO }}
        >
          {/* Song tint, a second color glow and the fine grooves of the disc. */}
          <div className="absolute inset-0 rounded-full bg-[color-mix(in_srgb,var(--song)_38%,white)] mix-blend-multiply" />
          <div className="absolute inset-0 rounded-full bg-[conic-gradient(from_200deg,transparent,color-mix(in_srgb,var(--song-2)_70%,transparent),transparent_35%,transparent_60%,color-mix(in_srgb,var(--song)_60%,transparent),transparent_90%)]" />
          <div className="absolute inset-0 rounded-full bg-[repeating-radial-gradient(circle,transparent_0_2px,rgb(255_255_255/0.22)_2px_3px)]" />
          {/* Center: clear ring with a double ink border and the spindle hole. */}
          <div className="absolute inset-[36%] rounded-full border-[length:max(2px,0.8cqmin)] border-double border-[color-mix(in_srgb,var(--song)_var(--jelly-ink),var(--jelly-ink-base))] bg-[color-mix(in_srgb,var(--song)_35%,white)] shadow-[0_0_0_0.12rem_white]" />
          <div className="absolute inset-[45.5%] rounded-full bg-[color-mix(in_srgb,var(--song)_45%,var(--jelly-ink-base))]" />
        </div>
      </div>
    </div>
  );
}
