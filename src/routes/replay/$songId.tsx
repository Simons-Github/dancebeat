import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { PlaceholderPage } from "@/components/PlaceholderPage";
import { PracticeScreen } from "@/components/practice/PracticeScreen";
import { ReplayShow } from "@/components/practice/ReplayShow";
import { useSongLibrary } from "@/hooks/useSongLibrary";
import { getLastRun } from "@/lib/game/session";
import { useT } from "@/lib/i18n";
import { danceOf } from "@/lib/sculpture/dance";

export const Route = createFileRoute("/replay/$songId")({
  component: Replay,
});

/**
 * The last round (in memory only, so a reload shows the fallback): first as a live video, then on
 * request next to the coach. Without 3D poses of the player there is only the comparison.
 */
function Replay() {
  const t = useT();
  const { songId } = Route.useParams();
  const { songs, loading } = useSongLibrary();
  const song = songs.find((s) => s.id === songId);
  const run = getLastRun(songId);
  const own = useMemo(
    () => (song && run ? danceOf({ ...song.choreo, frames: run.frames }) : null),
    [song, run],
  );
  const [compare, setCompare] = useState(false);
  if (!song && loading) return null;
  if (!song || !run)
    return (
      <PlaceholderPage title={t("replay.gone.title")}>{t("replay.gone.body")}</PlaceholderPage>
    );
  if (own && !compare)
    return <ReplayShow key={song.id} song={song} dance={own} onCompare={() => setCompare(true)} />;
  return (
    <PracticeScreen
      key={song.id}
      song={song}
      run={run}
      {...(own ? { onBack: () => setCompare(false) } : {})}
    />
  );
}
