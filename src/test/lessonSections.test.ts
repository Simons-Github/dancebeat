import { describe, expect, it } from "vitest";

import { lessonSections, sampleSection, sectionDistance } from "@/lib/lesson/sections";
import type { Angles, Frame, Move } from "@/lib/types";

const BPM = 120;
const BEAT = 500;

/** Arm and leg angles of movement `kind` at `beat`; kinds differ by far more than the threshold. */
const pose = (kind: string, beat: number): Angles => {
  const base = { A: 20, B: 80, C: 140, ".": 0 }[kind] ?? 0;
  const swing = kind === "." ? 0 : 30 * Math.sin((beat * Math.PI) / 2);
  return {
    leftShoulder: base + swing,
    rightShoulder: base - swing,
    leftElbow: base / 2,
    rightElbow: base / 2,
    leftKnee: swing,
    rightKnee: -swing,
  };
};

/** One letter per 8-count from `startBeat`, a move every second beat ("." rests without moves). */
function dance(pattern: string, startBeat = 4) {
  const frames: Frame[] = [];
  const moves: Move[] = [];
  const end = startBeat + pattern.length * 8;
  for (let q = 0; q < end * 4; q++) {
    const beat = q / 4;
    const kind = beat < startBeat ? "." : pattern[Math.floor((beat - startBeat) / 8)]!;
    frames.push({ timeMs: beat * BEAT, landmarks: [], angles: pose(kind, beat) });
  }
  for (let beat = startBeat; beat < end; beat += 2)
    if (pattern[Math.floor((beat - startBeat) / 8)] !== ".")
      moves.push({ timeMs: beat * BEAT, label: "", iconId: "", gold: false });
  return { bpm: BPM, frames, moves };
}

describe("lessonSections", () => {
  it("splits on 8-counts from the first move and marks repeats", () => {
    const sections = lessonSections(dance("AABA"));
    expect(sections.map((s) => s.startMs)).toEqual([4, 12, 20, 28].map((b) => b * BEAT));
    expect(sections.map((s) => s.group)).toEqual([0, 0, 1, 0]);
    expect(sections.map((s) => s.repeatOf)).toEqual([undefined, 0, undefined, 0]);
    expect(sections.map((s) => s.index)).toEqual([0, 1, 2, 3]);
  });

  it("covers every move without gaps or overlaps", () => {
    const choreo = dance("ABCAB");
    const sections = lessonSections(choreo);
    expect(sections.flatMap((s) => s.moves)).toEqual(choreo.moves.map((_, i) => i));
    sections.slice(1).forEach((s, i) => expect(s.startMs).toBe(sections[i]!.endMs));
    expect(sections[0]!.startMs).toBeLessThanOrEqual(choreo.moves[0]!.timeMs);
    expect(sections.at(-1)!.endMs).toBeGreaterThan(choreo.moves.at(-1)!.timeMs);
  });

  it("joins an 8-count without moves to the section before", () => {
    const sections = lessonSections(dance("A.B"));
    expect(sections).toHaveLength(2);
    expect(sections[0]!.endMs).toBe(20 * BEAT);
    expect(sections.every((s) => s.moves.length)).toBe(true);
  });

  it("joins a remainder shorter than 4 beats", () => {
    const choreo = dance("AA");
    const end = 22 * BEAT;
    choreo.moves.push({ timeMs: 20 * BEAT, label: "", iconId: "", gold: true });
    choreo.frames = choreo.frames.filter((f) => f.timeMs <= end);
    for (let t = choreo.frames.at(-1)!.timeMs + 125; t <= end; t += 125)
      choreo.frames.push({ timeMs: t, landmarks: [], angles: pose("A", t / BEAT) });
    const sections = lessonSections(choreo);
    expect(sections).toHaveLength(2);
    expect(sections[1]!.endMs).toBe(end);
    expect(sections[1]!.repeatOf).toBe(0);
    expect(sections[1]!.moves.at(-1)).toBe(choreo.moves.length - 1);
  });

  it("finds the phrase start when the first move is not on it", () => {
    const choreo = dance("ABABAB", 4);
    choreo.moves = choreo.moves.slice(4); // first move now half a phrase late
    const sections = lessonSections(choreo);
    expect((sections[0]!.startMs / BEAT - 4) % 8).toBe(0);
    expect(new Set(sections.map((s) => s.group)).size).toBe(2);
  });

  it("rates faster movement as harder", () => {
    const calm = dance("A");
    calm.frames = calm.frames.map((f) => ({
      ...f,
      angles: { leftShoulder: 20, rightShoulder: 20 },
    }));
    const moving = lessonSections(dance("A"))[0]!.difficulty;
    expect(lessonSections(calm)[0]!.difficulty).toBe(0);
    expect(moving).toBeGreaterThan(0.2);
    expect(moving).toBeLessThanOrEqual(1);
  });

  it("handles empty and short choreographies", () => {
    expect(lessonSections({ bpm: BPM, frames: [], moves: [] })).toEqual([]);
    const one = [{ timeMs: 2000, label: "", iconId: "", gold: false }];
    const sections = lessonSections({ bpm: BPM, frames: [], moves: one });
    expect(sections).toMatchObject([{ startMs: 2000, endMs: 2500, moves: [0], difficulty: 0 }]);
  });
});

describe("sectionDistance", () => {
  it("never counts missing angles as 0", () => {
    const full = Array.from({ length: 8 }, () => pose("B", 0));
    const partial = full.map(({ leftKnee: _, ...rest }) => rest);
    expect(sectionDistance(full, partial)).toBe(0);
    expect(
      sectionDistance(
        full,
        full.map(() => ({})),
      ),
    ).toBeNull();
  });

  it("knows nothing outside the frames", () => {
    const { frames } = dance("A", 0);
    expect(sampleSection(frames, 100 * BEAT, 1, BEAT)).toEqual([{}, {}, {}, {}]);
  });
});
