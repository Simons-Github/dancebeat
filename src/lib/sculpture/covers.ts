import { useSyncExternalStore } from "react";

import { MotionTrack } from "../coach3d/motion";
import type { Choreography, Song } from "../types";
import type { Dance } from "./dance";
import { sceneOf } from "./palette";
import type { SculptureStage } from "./stage";

/**
 * Covers of the song list: the dancer in the colors and a pose of each song, drawn once by the
 * stage of the menu and kept as long as the app runs.
 */
const WIDTH = 224;
const HEIGHT = 252;
/** One cover at a time, with a break, so that the dance in the menu stays smooth. */
const FIRST_MS = 500;
const NEXT_MS = 160;
/** Only the poses around the chosen moment are prepared, not the whole dance. */
const AROUND_MS = 400;

type Posed = Pick<Dance, "scene"> & { pose: ReturnType<MotionTrack["at"]> };

const done = new Map<string, string>();
const watchers = new Set<() => void>();

const keyOf = (song: Song) =>
  `${song.id} ${song.choreo.accentColor} ${song.choreo.secondaryColor} ${coverTimeMs(song.choreo)}`;

/** The moment on the cover: the first gold move, otherwise the move in the middle. */
export function coverTimeMs({ moves }: Pick<Choreography, "moves">): number | null {
  const move = moves.find((m) => m.gold) ?? moves[Math.floor(moves.length / 2)];
  return move?.timeMs ?? null;
}

/** Null without 3D poses: the cover is only the color and the title then. */
export function coverPose(choreo: Choreography): Posed | null {
  const at = coverTimeMs(choreo);
  if (at === null) return null;
  const frames = choreo.frames.filter((f) => Math.abs(f.timeMs - at) <= AROUND_MS);
  if (!MotionTrack.supports({ frames })) return null;
  return { scene: sceneOf(choreo), pose: MotionTrack.of({ ...choreo, frames }).at(at) };
}

/** Draws the missing covers one by one. Returns the stop function. */
export function paintCovers(stage: SculptureStage, songs: readonly Song[]): () => void {
  const open = songs.filter((s) => !done.has(keyOf(s)));
  let timer: ReturnType<typeof setTimeout>;
  const next = () => {
    const song = open.shift();
    if (!song) return;
    const posed = coverPose(song.choreo);
    if (posed) {
      const url = stage.portrait(posed, WIDTH, HEIGHT).toDataURL("image/png");
      done.set(keyOf(song), url);
      for (const w of watchers) w();
    }
    timer = setTimeout(next, NEXT_MS);
  };
  timer = setTimeout(next, FIRST_MS);
  return () => clearTimeout(timer);
}

const watch = (on: () => void) => {
  watchers.add(on);
  return () => void watchers.delete(on);
};

/** The cover picture of a song once it is drawn. */
export function useCover(song: Song): string | undefined {
  return useSyncExternalStore(watch, () => done.get(keyOf(song)));
}
