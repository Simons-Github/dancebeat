import { describe, expect, it } from "vitest";

import { DEMO_LEAD_MS, DEMO_ROUND_MS, demoRound } from "@/lib/game/demoRound";
import type { Song } from "@/lib/types";
import { makeChoreo, makeSong } from "./fixtures";

const song = (choreo: unknown): Song => makeSong({ ...makeChoreo(), ...(choreo as object) });

describe("demoRound", () => {
  const files = import.meta.glob<{ default: unknown }>("../data/demos/*.choreo.json");

  it.each(Object.keys(files))(
    "%s: half a minute with a gold move and room for the title",
    async (f) => {
      const full = song((await files[f]!()).default);
      const round = demoRound(full);
      const { moves, frames } = round.choreo;
      expect(moves.length).toBeGreaterThan(8);
      expect(moves.length).toBeLessThan(full.choreo.moves.length);
      expect(moves.at(-1)!.timeMs - moves[0]!.timeMs).toBeLessThanOrEqual(DEMO_ROUND_MS);
      expect(moves.some((m) => m.gold)).toBe(true);
      expect(round.startOffsetMs).toBeCloseTo(
        Math.max(0, moves[0]!.timeMs - DEMO_LEAD_MS + full.choreo.offsetMs + full.syncOffsetMs),
      );
      // Poses for every moment, and never the frames of the whole song (danceOf remembers by them).
      expect(frames[0]!.timeMs).toBeLessThanOrEqual(moves[0]!.timeMs);
      expect(frames.at(-1)!.timeMs).toBeGreaterThanOrEqual(moves.at(-1)!.timeMs);
      expect(frames.length).toBeLessThan(full.choreo.frames.length);
      expect(full.choreo.moves.length).toBeGreaterThan(moves.length);
    },
  );

  it("keeps a song without moves as it is", () => {
    const empty = song({ moves: [] });
    expect(demoRound(empty)).toBe(empty);
  });
});
