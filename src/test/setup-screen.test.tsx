import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { probeMotionSensor, requestMotionPermission } from "@/lib/motion";
import type { Song } from "@/lib/types";
import { routeTree } from "@/routeTree.gen";
import { makeChoreo, makeSong } from "./fixtures";

const library = vi.hoisted(() => ({ songs: [] as Song[], loading: false }));
vi.mock("@/hooks/useSongLibrary", () => ({
  useSongLibrary: () => ({ songs: library.songs, loading: library.loading }),
}));

vi.mock("@/lib/motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/motion")>()),
  requestMotionPermission: vi.fn(),
  probeMotionSensor: vi.fn(),
}));

const getUserMedia = vi.fn();

let router: ReturnType<typeof createRouter>;

async function renderAt(path: string) {
  router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  const song = { ...makeSong({ ...makeChoreo(), title: "Pink Pulse" }), title: "Pink Pulse" };
  library.songs = [{ ...song, id: "song-1" }];
  getUserMedia.mockReset();
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia,
      enumerateDevices: async () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Aufstellhilfe", () => {
  it("erklärt den Datenschutz ohne externe Abrufe und fragt die Kamera erst nach dem Tippen an", async () => {
    await renderAt("/setup/song-1");
    expect(await screen.findByRole("button", { name: "Kamera starten" })).toBeInTheDocument();
    const note = screen.getByText(/Kamerabilder verlassen dein Gerät nie/);
    expect(note).not.toHaveTextContent(/jsDelivr|Google/);
    expect(getUserMedia).not.toHaveBeenCalled();

    getUserMedia.mockRejectedValue(new DOMException("x", "NotAllowedError"));
    fireEvent.click(screen.getByRole("button", { name: "Kamera starten" }));
    expect(
      await screen.findByText(/Die Bewegungserkennung läuft vollständig auf deinem Gerät/),
    ).toBeInTheDocument();
  });

  it("nennt bei lokalem Song keinen Musik-Abruf", async () => {
    await renderAt("/setup/song-1");
    const note = await screen.findByText(/Kamerabilder verlassen dein Gerät nie/);
    expect(note).not.toHaveTextContent("Die Musik");
  });

  it("nennt bei YouTube-Song YouTube und die IP-Adresse", async () => {
    library.songs = [{ ...library.songs[0]!, source: { type: "youtube", videoId: "dQw4w9WgXcQ" } }];
    await renderAt("/setup/song-1");
    const note = await screen.findByText(/Kamerabilder verlassen dein Gerät nie/);
    expect(note).toHaveTextContent(
      "Die Musik kommt von YouTube (Skript von youtube.com, Video über youtube-nocookie.com); YouTube sieht dabei deine IP-Adresse.",
    );
  });

  it("nennt bei Spotify-Song die Spotify-Hosts und was Spotify sieht", async () => {
    library.songs = [
      {
        ...library.songs[0]!,
        source: { type: "spotify", trackUri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" },
      },
    ];
    await renderAt("/setup/song-1");
    const note = await screen.findByText(/Kamerabilder verlassen dein Gerät nie/);
    expect(note).toHaveTextContent(
      "Die Musik kommt von Spotify (Skript von sdk.scdn.co, Anmeldung und Wiedergabe über accounts.spotify.com und api.spotify.com); Spotify sieht dabei deine IP-Adresse und welchen Song du spielst.",
    );
    expect(note).not.toHaveTextContent("YouTube");
  });

  it("nennt bei URL-Song den Hostnamen", async () => {
    library.songs = [
      {
        ...library.songs[0]!,
        source: { type: "url", url: "https://media.example.org:8080/a/track.mp3" },
      },
    ];
    await renderAt("/setup/song-1");
    const note = await screen.findByText(/Kamerabilder verlassen dein Gerät nie/);
    expect(note).toHaveTextContent(
      "Die Musik wird von media.example.org:8080 geladen; der Server sieht deine IP-Adresse.",
    );
  });

  it("zeigt nach verweigerter Berechtigung eine Erklärung mit „Erneut versuchen“", async () => {
    getUserMedia.mockRejectedValue(new DOMException("x", "NotAllowedError"));
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Kamera starten" }));
    expect(await screen.findByText("Kamera-Zugriff verweigert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Erneut versuchen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Los geht's" })).toBeDisabled();

    getUserMedia.mockRejectedValue(new DOMException("x", "NotFoundError"));
    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    expect(await screen.findByText("Keine Kamera gefunden")).toBeInTheDocument();
  });

  it("bietet die Kamera-Auswahl auch an, wenn keine Kamera startet, und behält die gespeicherte", async () => {
    localStorage.setItem("dancebeat.settings", JSON.stringify({ cameraId: "iphone" }));
    (navigator.mediaDevices as { enumerateDevices: () => Promise<unknown[]> }).enumerateDevices =
      async () => [
        { kind: "videoinput", deviceId: "mac", label: "FaceTime HD" },
        { kind: "videoinput", deviceId: "iphone", label: "iPhone" },
      ];
    getUserMedia.mockRejectedValue(new DOMException("x", "NotReadableError"));
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Kamera starten" }));
    expect(await screen.findByText("Kamera wird bereits verwendet")).toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Kamera" })).toBeInTheDocument();
    // Tried the stored camera, then the default one.
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem("dancebeat.settings") ?? "{}")).toMatchObject({
      cameraId: "iphone",
    });
  });

  it("meldet einen unbekannten Song", async () => {
    await renderAt("/setup/gibt-es-nicht");
    expect(await screen.findByText("Song nicht gefunden")).toBeInTheDocument();
  });
});

describe("Aufstellhilfe: Ohne Kamera spielen", () => {
  const permission = vi.mocked(requestMotionPermission);
  const probe = vi.mocked(probeMotionSensor);
  beforeEach(() => {
    permission.mockReset();
    probe.mockReset();
    probe.mockResolvedValue(true);
  });

  it("Knopf in der Startkarte; erlaubt → Spiel im Bewegungsmodus ohne Kamera", async () => {
    permission.mockResolvedValue("granted");
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Ohne Kamera spielen" }));
    expect(permission).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Ohne Kamera spielen" })).toBeDisabled();
    await waitFor(() => expect(router.state.location.pathname).toBe("/play/song-1"));
    expect(router.state.location.search).toEqual({ mode: "motion" });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("abgelehnt → Meldung, bleibt auf der Aufstellhilfe", async () => {
    permission.mockResolvedValue("denied");
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Ohne Kamera spielen" }));
    expect(await screen.findByText(/Bewegungssensor nicht erlaubt/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/setup/song-1");
    expect(probe).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ohne Kamera spielen" })).toBeEnabled();
  });

  it("erlaubt, aber keine Messwerte (Desktop, kein Sensor) → Meldung statt Spiel", async () => {
    permission.mockResolvedValue("granted");
    probe.mockResolvedValue(false);
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Ohne Kamera spielen" }));
    expect(await screen.findByText("Dieses Gerät hat keinen Bewegungssensor.")).toBeInTheDocument();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe("/setup/song-1");
  });

  it("kein Sensor → eigene Meldung", async () => {
    permission.mockResolvedValue("unsupported");
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Ohne Kamera spielen" }));
    expect(await screen.findByText("Dieses Gerät hat keinen Bewegungssensor.")).toBeInTheDocument();
  });

  it("auch neben dem Kamera-Fehler verfügbar", async () => {
    getUserMedia.mockRejectedValue(new DOMException("x", "NotAllowedError"));
    await renderAt("/setup/song-1");
    fireEvent.click(await screen.findByRole("button", { name: "Kamera starten" }));
    expect(await screen.findByText("Kamera-Zugriff verweigert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ohne Kamera spielen" })).toBeInTheDocument();
  });
});
