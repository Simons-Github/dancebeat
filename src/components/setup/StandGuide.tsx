import { useCallback, useMemo, useState } from "react";

import { DancingCoach } from "@/components/coach/DancingCoach";
import { SculptureView } from "@/components/sculpture/SculptureView";
import { useT } from "@/lib/i18n";
import { standingSample } from "@/lib/coach3d/motion";
import { danceOf } from "@/lib/sculpture/dance";
import type { Insets } from "@/lib/sculpture/stage";
import type { Song } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Distance from the edge of the picture to head and feet: inside the corners, with some air. */
const FREE: Insets = { left: 0, right: 0, top: 36, bottom: 32 };
const free = () => FREE;
const still = () => 0;
const STANDING = { at: standingSample };

const CORNERS = [
  "top-0 left-0 rounded-tl-3xl border-t-4 border-l-4",
  "top-0 right-0 rounded-tr-3xl border-t-4 border-r-4",
  "bottom-0 left-0 rounded-bl-3xl border-b-4 border-l-4",
  "bottom-0 right-0 rounded-br-3xl border-b-4 border-r-4",
];

/** How to stand, as a picture: the dancer from head to toe between the corners of a viewfinder. */
export function StandGuide({ song, className }: { song: Song; className?: string }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  // The song gives the colors; she herself just stands there.
  const dance = useMemo(() => {
    const own = danceOf(song.choreo);
    return own && { ...own, track: STANDING };
  }, [song.choreo]);
  const onFailed = useCallback(() => setFailed(true), []);
  return (
    <div className={cn("relative", className)}>
      {dance && !failed ? (
        <SculptureView
          mode="setup"
          dance={dance}
          title={song.title}
          bpm={song.bpm}
          timeMs={still}
          label={t("settings.setup.picture")}
          free={free}
          onFailed={onFailed}
          className="absolute inset-0"
        />
      ) : (
        song.choreo.moves.length > 0 && (
          <DancingCoach song={song} className="pointer-events-none absolute inset-x-0 inset-y-6" />
        )
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-1 left-1/2 aspect-[2/3] max-w-[80%] -translate-x-1/2"
      >
        {CORNERS.map((c) => (
          <span key={c} className={cn("absolute size-12 border-white", c)} />
        ))}
      </div>
    </div>
  );
}
