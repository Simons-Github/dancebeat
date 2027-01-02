import { useEffect, useRef, useState, type CSSProperties } from "react";

import { titleLines } from "@/lib/sculpture/lines";
import { cn } from "@/lib/utils";
import { SCULPTURE } from "@/theme";

/** Width of a letter of the title, as a share of its size. */
const LETTER = 0.5;

function Lines({ title, most, height }: { title: string; most: number; height: number }) {
  const lines = titleLines(title, most);
  const longest = Math.max(...lines.map((l) => l.length), 4);
  // `cqw` and `cqh`: the free part of the screen, so long and short titles both fill it.
  const fontSize = `min(${100 / (longest * LETTER)}cqw, ${height / Math.max(1, lines.length)}cqh)`;
  return (
    <p className="font-title leading-[0.86] whitespace-nowrap" style={{ fontSize }}>
      {lines.map((line, i) => (
        // The last line starts from the other side, so the dancer stands in the gap.
        <span key={i} className={cn("block", i > 0 && i === lines.length - 1 && "text-right")}>
          {line}
        </span>
      ))}
    </p>
  );
}

/**
 * The stage of the dancer: the song title, as big as the screen, in a darker tone of the page. Put
 * it before the 3D scene, whose canvas is see-through. A gold move (`gold`: a new id each) turns it
 * to chrome for as long as the chrome of the hands flows. Decoration: the title is also given as
 * text on each screen.
 */
export function TitleWall({
  title,
  shown = true,
  gold = null,
  band,
  className,
}: {
  title: string;
  /** False: only gold moves show it. */
  shown?: boolean;
  gold?: number | null;
  /** Colors of the chrome. */
  band: readonly string[];
  /** Edges of the free part. */
  className?: string;
}) {
  const [lit, setLit] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    // The next ordinary move sets `gold` back to null; the chrome still runs out by itself.
    if (gold === null) return;
    clearTimeout(timer.current);
    setLit(true);
    timer.current = setTimeout(() => setLit(false), SCULPTURE.burst.gold * 1000);
  }, [gold]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const layer = (look: string, on: boolean) => (
    <div
      className={cn(
        "absolute inset-0 transition-opacity",
        look,
        on ? "duration-150" : "duration-700",
      )}
      style={{ opacity: on ? 1 : 0 }}
    >
      <div className="landscape:hidden">
        <Lines title={title} most={3} height={100} />
      </div>
      <div className="hidden landscape:block">
        <Lines title={title} most={2} height={104} />
      </div>
    </div>
  );
  return (
    <div
      aria-hidden
      data-title-wall={lit ? "gold" : shown ? "tone" : "off"}
      className={cn("pointer-events-none absolute [container-type:size]", className)}
      style={{ "--band-a": band[1], "--band-b": band[2], "--band-c": band[3] } as CSSProperties}
    >
      {layer("text-(--wall)", shown && !lit)}
      {layer("text-chrome", lit)}
    </div>
  );
}
