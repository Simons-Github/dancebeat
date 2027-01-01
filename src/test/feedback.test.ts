import { describe, expect, it } from "vitest";

import {
  DEVIATION_TOLERANCE_DEG,
  WEAKEST_SECTIONS,
  analyzeRun,
  type PlayerSample,
} from "../lib/feedback/analyze";
import { angleDiff } from "../lib/angle";
import { frameAt } from "../lib/pose";
import type { AngleKey, Angles, Frame } from "../lib/types";

const KEYS = Object.keys(DEVIATION_TOLERANCE_DEG) as AngleKey[];
const wrap = (a: number) => angleDiff(a, 0);

/** Every joint swings with its own phase around `center`. */
const pose = (t: number, center = 0): Angles =>
  Object.fromEntries(KEYS.map((k, i) => [k, wrap(center + 40 * Math.sin(t / 300 + i))]));
const choreo = (center = 0): Frame[] =>
  Array.from({ length: 321 }, (_, i) => ({
    timeMs: i * 50,
    landmarks: [],
    angles: pose(i * 50, center),
  }));
const frames = choreo();
const sections = [0, 1, 2, 3].map((i) => ({ startMs: i * 4000, endMs: (i + 1) * 4000 }));

/** A player dancing `frames`, `lateMs` behind, changed by `change`. */
const dance = (
  lateMs = 0,
  change: (a: Angles, t: number) => Angles | null = (a) => a,
  of = frames,
): PlayerSample[] =>
  Array.from({ length: 160 }, (_, i) => {
    const timeMs = i * 100 + 20;
    return { timeMs, angles: change({ ...frameAt(of, timeMs - lateMs)!.angles }, timeMs) };
  });

const offset = (key: AngleKey, by: number) => (a: Angles) => ({ ...a, [key]: wrap(a[key]! + by) });

describe("analyzeRun", () => {
  it("reports nothing for an identical run", () => {
    const out = analyzeRun(frames, sections, dance());
    for (const s of out.sections) {
      expect(s.status).toBe("ok");
      expect(s.coverage).toBe(1);
      expect(s.deviationDeg).toBeCloseTo(0, 0);
      expect(s.focus).toEqual([]);
    }
  });

  it("does not take lateness or lead for a wrong joint", () => {
    for (const late of [200, -200]) {
      const out = analyzeRun(frames, sections, dance(late));
      for (const s of out.sections) {
        expect(s.deviationDeg).toBeLessThan(2);
        expect(s.focus).toEqual([]);
      }
    }
  });

  it("names the shifted joint with its sign, across the ±180° wrap", () => {
    const turned = choreo(170);
    for (const by of [50, -50]) {
      const out = analyzeRun(turned, sections, dance(0, offset("leftKnee", by), turned));
      expect(out.ranked[0]).toBe("leftKnee");
      for (const s of out.sections) {
        expect(s.ranked[0]).toBe("leftKnee");
        expect(s.focus).toEqual(["leftKnee"]);
        expect(s.joints.leftKnee!.signedDeg).toBeCloseTo(by, 0);
        expect(s.joints.leftKnee!.deviationDeg).toBeCloseTo(50, 0);
      }
    }
  });

  it("skips missing angles instead of counting them as 0", () => {
    const out = analyzeRun(
      frames,
      sections,
      dance(0, ({ leftElbow: _, ...rest }) => rest),
    );
    for (const s of out.sections) {
      expect(s.joints.leftElbow).toBeUndefined();
      expect(s.deviationDeg).toBeCloseTo(0, 0);
    }
  });

  it("calls a barely visible section unknown, not bad", () => {
    const player = dance(0, (a, t) => (t >= 4000 && t < 7000 ? null : a));
    const out = analyzeRun(frames, sections, player);
    const hidden = out.sections[1]!;
    expect(hidden.status).toBe("unknown");
    expect(hidden.coverage).toBeLessThan(0.5);
    expect(hidden.deviationDeg).toBeNull();
    expect(hidden.focus).toEqual([]);
    expect(out.weakest).not.toContain(1);
  });

  it("ranks the weakest sections, at most three", () => {
    const player = dance(0, (a, t) => offset("rightHip", Math.floor(t / 4000) * 20)(a));
    const out = analyzeRun(frames, sections, player);
    expect(out.weakest).toHaveLength(WEAKEST_SECTIONS);
    expect(out.weakest).toEqual([3, 2, 1]);
  });

  it("copes with empty input", () => {
    for (const out of [
      analyzeRun([], sections, dance()),
      analyzeRun(frames, sections, []),
      analyzeRun(frames, [], dance()),
    ]) {
      expect(out.sections.every((s) => s.status === "unknown")).toBe(true);
      expect(out.weakest).toEqual([]);
      expect(out.ranked).toEqual([]);
    }
  });
});
