import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetSessionForTests, setLastRun } from "@/lib/game/session";
import { frameAt } from "@/lib/pose";
import type { Song } from "@/lib/types";
import { routeTree } from "@/routeTree.gen";
import { makeChoreo, makeSong } from "./fixtures";

const library = vi.hoisted(() => ({ songs: [] as Song[] }));
vi.mock("@/hooks/useSongLibrary", () => ({
  SONGS_QUERY_KEY: ["songs"],
  useSongLibrary: () => ({ songs: library.songs, loading: false }),
}));
const audio = vi.hoisted(() => ({
  playing: false,
  refuse: false,
  broken: false,
  timeMs: 0,
  rates: [] as number[],
  seeks: [] as number[],
}));
vi.mock("@/lib/audio/sources", () => ({
  createSource: () => ({
    type: "local",
    lowPrecision: false,
    load: async () => {},
    play: async () => {
      const { PlayRefusedError } = await import("@/lib/audio/errors");
      if (audio.broken) throw new Error("Die Audiodatei konnte nicht dekodiert werden.");
      if (audio.refuse) throw new PlayRefusedError();
      audio.playing = true;
    },
    pause: () => void (audio.playing = false),
    seek: (ms: number) => {
      audio.timeMs = ms;
      audio.seeks.push(ms);
    },
    getTimeMs: () => audio.timeMs,
    setVolume: () => {},
    setRate: (r: number) => audio.rates.push(r),
    onEnded: () => {},
    onError: () => {},
    destroy: () => {},
  }),
}));

const ID = "song-1";
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 40)));
async function renderAt(path: string) {
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await act(async () => router.load());
  render(<RouterProvider router={router} />);
  await settle();
  return router;
}
const parts = () => within(screen.getByRole("list", { name: "Abschnitte" })).getAllByRole("button");

beforeEach(() => {
  // 24 moves, one every 500 ms: three sections of eight beats at 120 BPM.
  const poses = Array.from({ length: 24 }, (_, i) => ({ la: 20 + ((i * 47) % 150), ra: 90 }));
  library.songs = [
    { ...makeSong(makeChoreo(poses)), id: ID, title: "Pink Pulse", syncOffsetMs: 3000 },
  ];
  Object.assign(audio, {
    playing: false,
    refuse: false,
    broken: false,
    timeMs: 0,
    rates: [],
    seeks: [],
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  resetSessionForTests();
});

describe("Übungsmodus", () => {
  it("zeigt die Abschnitte, startet von selbst und springt zum gewählten", async () => {
    await renderAt(`/practice/${ID}`);
    expect(parts().length).toBeGreaterThanOrEqual(3);
    expect(audio.playing).toBe(true);
    const before = audio.timeMs;
    fireEvent.click(parts()[1]!);
    await settle();
    expect(parts()[1]).toHaveAttribute("aria-pressed", "true");
    expect(audio.timeMs).toBeGreaterThan(before);
  });

  it("beginnt am Ende des Abschnitts von vorn; ohne Schleife hält es an", async () => {
    await renderAt(`/practice/${ID}`);
    const start = audio.timeMs;
    await act(async () => void (audio.timeMs = start + 60_000));
    await settle();
    expect(audio.timeMs).toBe(start);
    expect(audio.playing).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    await settle();
    await act(async () => void (audio.timeMs = start + 60_000));
    await settle();
    expect(audio.playing).toBe(false);
    expect(screen.getAllByRole("button", { name: "Abspielen" }).length).toBeGreaterThan(0);
  });

  it("stellt das Tempo der Quelle um", async () => {
    await renderAt(`/practice/${ID}`);
    fireEvent.click(screen.getByRole("button", { name: "0,5×" }));
    await settle();
    expect(audio.rates.at(-1)).toBe(0.5);
  });

  it("Spotify läuft nur in normalem Tempo und das steht da", async () => {
    library.songs = [
      { ...library.songs[0]!, source: { type: "spotify", trackUri: "spotify:track:abc" } },
    ];
    await renderAt(`/practice/${ID}`);
    expect(screen.queryByRole("button", { name: "0,5×" })).toBeNull();
    expect(screen.getByText(/nur in normalem Tempo|nur im normalen Tempo/)).toBeInTheDocument();
  });

  it("verweigerter Start: große Abspieltaste statt Fehler", async () => {
    audio.refuse = true;
    await renderAt(`/practice/${ID}`);
    expect(audio.playing).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    audio.refuse = false;
    fireEvent.click(screen.getAllByRole("button", { name: "Abspielen" })[0]!);
    await settle();
    expect(audio.playing).toBe(true);
  });

  it("meldet einen echten Wiedergabefehler", async () => {
    audio.broken = true;
    await renderAt(`/practice/${ID}`);
    expect(screen.getByRole("alert")).toHaveTextContent("dekodiert");
  });

  it("Tempowechsel beginnt den Durchgang neu", async () => {
    await renderAt(`/practice/${ID}`);
    const start = audio.timeMs;
    await act(async () => void (audio.timeMs = start + 2500));
    fireEvent.click(screen.getByRole("button", { name: "0,75×" }));
    expect(audio.timeMs).toBe(start);
  });

  it("öffnet den Abschnitt aus der Adresse; Unsinn und unbekannte Songs fallen zurück", async () => {
    await renderAt(`/practice/${ID}?section=2`);
    expect(parts()[2]).toHaveAttribute("aria-pressed", "true");
    cleanup();
    await renderAt(`/practice/${ID}?section=abc`);
    expect(parts()[0]).toHaveAttribute("aria-pressed", "true");
    cleanup();
    await renderAt("/practice/unknown");
    expect(screen.getByText("Song nicht gefunden")).toBeInTheDocument();
  });
});

describe("Übungsmodus ohne Kamera", () => {
  afterEach(() => void Reflect.deleteProperty(navigator, "mediaDevices"));

  it("nennt den Grund und versucht es auf Knopfdruck erneut", async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException("none", "NotFoundError"));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: async () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    await renderAt(`/practice/${ID}`);
    fireEvent.click(screen.getByRole("button", { name: /^Kamera/ }));
    await settle();
    const alert = screen.getByRole("alert");
    const before = getUserMedia.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Erneut versuchen" }));
    await settle();
    expect(getUserMedia.mock.calls.length).toBeGreaterThan(before);
  });
});

describe("Replay", () => {
  const record = (change: number) => {
    const { frames } = library.songs[0]!.choreo;
    const samples = Array.from({ length: 120 }, (_, i) => {
      const a = { ...frameAt(frames, i * 100)!.angles };
      if (i < 40 && a.leftShoulder != null) a.leftShoulder += change;
      return { timeMs: i * 100, angles: a };
    });
    setLastRun({ songId: ID, samples, frames: [] });
  };

  it("nennt die Stelle mit dem größten Abstand und führt zum Üben dorthin", async () => {
    record(80);
    const router = await renderAt(`/replay/${ID}`);
    expect(screen.getByText("Größte Abweichung: linker Arm")).toBeInTheDocument();
    expect(parts()[0]).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("link", { name: "Diese Stelle üben" }));
    await settle();
    expect(router.state.location.pathname).toBe(`/practice/${ID}`);
    expect(router.state.location.search).toEqual({ section: 0 });
  });

  it("findet bei gleichem Tanz keine Schwachstelle", async () => {
    record(0);
    await renderAt(`/replay/${ID}`);
    expect(screen.queryByText("Hier war der Abstand am größten")).toBeNull();
    expect(screen.getByText(/nirgends deutlich/)).toBeInTheDocument();
  });

  it("ohne Aufnahme (neu geladen) erklärt es, warum nichts da ist", async () => {
    await renderAt(`/replay/${ID}`);
    expect(screen.getByText("Kein Replay vorhanden")).toBeInTheDocument();
  });
});
