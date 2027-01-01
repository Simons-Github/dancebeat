import { useEffect } from "react";
import { createFileRoute, useSearch } from "@tanstack/react-router";

import { PlaceholderPage } from "@/components/PlaceholderPage";
import { PracticeScreen } from "@/components/practice/PracticeScreen";
import { useSongLibrary } from "@/hooks/useSongLibrary";
import { useSongTheme } from "@/hooks/useSongTheme";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/practice/$songId")({
  // `?section=3` opens a section directly (from the replay); anything unusable is the first one.
  validateSearch: (search: Record<string, unknown>): { section?: number | undefined } => {
    const n = Number(search["section"]);
    // Named even when unusable: the router would otherwise pass the raw value through.
    return { section: Number.isInteger(n) && n >= 0 ? n : undefined };
  },
  component: Practice,
});

function Practice() {
  const t = useT();
  const { songId } = Route.useParams();
  const { section } = useSearch({ from: "/practice/$songId" });
  const { songs, loading } = useSongLibrary();
  const { setTheme } = useSongTheme();
  const song = songs.find((s) => s.id === songId);

  useEffect(() => {
    if (song)
      setTheme({
        accent: song.choreo.accentColor,
        secondary: song.choreo.secondaryColor,
        bpm: song.bpm,
      });
  }, [song, setTheme]);

  if (!song)
    return loading ? null : (
      <PlaceholderPage title={t("shell.route.noSong.title")}>
        {t("shell.route.noSong.body")}
      </PlaceholderPage>
    );
  if (song.choreo.moves.length === 0)
    return (
      <PlaceholderPage title={t("shell.route.noMoves.title")}>
        {t("shell.route.noMoves.body")}
      </PlaceholderPage>
    );
  return <PracticeScreen key={song.id} song={song} initialSection={section ?? 0} />;
}
