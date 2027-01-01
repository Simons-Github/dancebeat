import { createFileRoute } from "@tanstack/react-router";

import { PlaceholderPage } from "@/components/PlaceholderPage";
import { PracticeScreen } from "@/components/practice/PracticeScreen";
import { useSongLibrary } from "@/hooks/useSongLibrary";
import { getLastRun } from "@/lib/game/session";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/replay/$songId")({
  component: Replay,
});

/** The last round against the coach (in memory only, so a reload shows the fallback). */
function Replay() {
  const t = useT();
  const { songId } = Route.useParams();
  const { songs, loading } = useSongLibrary();
  const song = songs.find((s) => s.id === songId);
  const run = getLastRun(songId);
  if (!song && loading) return null;
  if (!song || !run)
    return (
      <PlaceholderPage title={t("replay.gone.title")}>{t("replay.gone.body")}</PlaceholderPage>
    );
  return <PracticeScreen key={song.id} song={song} run={run} />;
}
