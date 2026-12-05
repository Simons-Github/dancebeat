import { cn } from "@/lib/utils";

/* Hardware of the player that is pure decoration: strap loop, gold-set stones, speaker holes. */

const LOOP = "M9 44V25a21 21 0 0 1 42 0v19";

/** A solid metal strap loop standing on top of the case. */
export function StrapLoop({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 66 50" className={cn("pointer-events-none", className)}>
      <ellipse cx="55" cy="46" rx="11" ry="4" style={{ fill: "var(--shade)" }} opacity="0.35" />
      <path d={LOOP} fill="none" strokeWidth="12" style={{ stroke: "var(--trim-deep)" }} />
      <path d={LOOP} fill="none" strokeWidth="8" style={{ stroke: "var(--trim-dark)" }} />
      <path
        d={LOOP}
        fill="none"
        strokeWidth="5"
        transform="translate(-1 -0.8)"
        style={{ stroke: "var(--trim-mid)" }}
      />
      <path
        d={LOOP}
        fill="none"
        strokeWidth="1.6"
        transform="translate(-2.2 -1.8)"
        stroke="white"
        opacity="0.85"
      />
      {[0, 42].map((x) => (
        <rect
          key={x}
          x={x}
          y="40"
          width="18"
          height="8"
          rx="3"
          style={{ fill: "var(--trim-mid)", stroke: "var(--trim-deep)" }}
        />
      ))}
    </svg>
  );
}

const SETTING =
  "absolute rounded-full bg-[radial-gradient(circle_at_35%_30%,var(--gem-light),var(--gem-gold)_55%,var(--gem-dark))]";

const HEART =
  "M50 86C20 62 4 46 4 27 4 12 15 4 27 4c10 0 19 6 23 15C54 10 63 4 73 4c12 0 23 8 23 23 0 19-16 35-46 59z";

function SetHeart({ className }: { className: string }) {
  return (
    <svg viewBox="-6 -6 112 102" className={cn("absolute", className)}>
      <path
        d={HEART}
        strokeWidth="10"
        style={{ fill: "color-mix(in srgb, var(--song) 40%, white)", stroke: "var(--gem-gold)" }}
      />
      <path d="M27 14L38 40 16 32z" fill="white" opacity="0.85" />
      <path d="M50 24L36 40 50 76 64 40z" fill="white" opacity="0.35" />
    </svg>
  );
}

function SetStar({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("absolute", className)}>
      <path
        d="M20 0Q23 17 40 20 23 23 20 40 17 23 0 20 17 17 20 0z"
        style={{ fill: "var(--gem-gold)", stroke: "var(--gem-dark)" }}
      />
      <path d="M20 4V20H5Q17 17 20 4z" style={{ fill: "var(--gem-light)" }} />
    </svg>
  );
}

/** Stones and speaker holes beside the wheel; every raised piece throws a small shadow. */
export function CaseStones({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none *:drop-shadow-[1px_3px_2px_color-mix(in_srgb,var(--shade)_55%,transparent)]",
        className,
      )}
    >
      <span className={cn(SETTING, "top-[10%] left-[7%] size-3")} />
      <span className={cn(SETTING, "top-[26%] left-[15%] size-2")} />
      <SetHeart className="bottom-[22%] left-[8%] w-7" />
      <SetHeart className="bottom-[2%] left-0 w-6 -rotate-12" />
      <SetHeart className="top-[12%] right-[4%] w-7 rotate-12" />
      <span className={cn(SETTING, "top-[34%] right-[2%] size-3.5")} />
      <SetStar className="right-[3%] bottom-[28%] w-9" />
      <SetStar className="right-[15%] bottom-[18%] w-5" />
      <span className="absolute right-0 bottom-0 h-[22px] w-[54px] bg-[radial-gradient(circle,color-mix(in_srgb,var(--shade)_80%,transparent)_2px,transparent_2.6px)] bg-[length:9px_11px]" />
    </div>
  );
}
