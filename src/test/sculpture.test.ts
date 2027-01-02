import { describe, expect, it } from "vitest";

import type { MotionSample } from "@/lib/coach3d/motion";
import { REST_BONES } from "@/lib/coach3d/motion";
import { contrast, hexToRgb } from "@/lib/contrast";
import { titleLines } from "@/lib/sculpture/lines";
import { sceneOf } from "@/lib/sculpture/palette";
import { HandPath, POINT } from "@/lib/sculpture/path";
import { DanceQuality, NEUTRAL } from "@/lib/sculpture/quality";
import { posterName } from "@/lib/sculpture/poster";
import { bestSection } from "@/lib/sculpture/section";
import { MIN_CONTRAST, SCULPTURE, SONG_PALETTES } from "@/theme";

const moves = (gap: number, n = 40) =>
  Array.from({ length: n }, (_, i) => ({ timeMs: 2000 + i * gap }));

/** The whole body drifts sideways at `speed(t)` metres per second. */
const track = (x: (t: number) => number) => ({
  at: (t: number): MotionSample => ({
    pose: { yawDeg: 0, bones: REST_BONES },
    pelvis: [x(t), 0.9, 0],
  }),
});

describe("DanceQuality", () => {
  it("ist neutral, solange nichts bewertet wurde", () => {
    const q = new DanceQuality(moves(1000), 0, 45_000);
    q.update(5000);
    expect(q.at(2000)).toBeCloseTo(NEUTRAL, 5);
  });

  it.each([1000, 469])("zeigt ein einzelnes X zwischen PERFECTs (Abstand %i ms)", (gap) => {
    const list = moves(gap);
    const q = new DanceQuality(list, 0, 45_000);
    list.forEach((m, i) => q.judge(i, i === 10 ? "X" : "PERFECT", m.timeMs + 250));
    q.settle();
    expect(q.at(list[10]!.timeMs)).toBeLessThan(0.15);
    expect(q.at(list[9]!.timeMs)).toBeGreaterThan(0.9);
    expect(q.at(list[11]!.timeMs)).toBeGreaterThan(0.9);
  });

  it("lässt eine Wertung weich einfließen", () => {
    const q = new DanceQuality(moves(1000), 0, 45_000);
    q.judge(3, "X", 5250);
    const levels = [5250, 5350, 5450, 5550].map((now) => {
      q.update(now);
      return q.at(5000);
    });
    expect(levels[0]).toBeCloseTo(NEUTRAL, 2);
    expect(levels[1]).toBeLessThan(levels[0]!);
    expect(levels[2]).toBeLessThan(levels[1]!);
    expect(levels[3]).toBeLessThan(0.1);
  });

  it("stuft alle fünf Wertungen ab", () => {
    const list = moves(1000);
    const q = new DanceQuality(list, 0, 45_000);
    (["PERFECT", "SUPER", "GOOD", "OK", "X"] as const).forEach((r, i) => q.judge(i * 4, r, 0));
    q.settle();
    const levels = [0, 4, 8, 12, 16].map((i) => q.at(list[i]!.timeMs));
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(new Set(levels.map((l) => l.toFixed(1))).size).toBe(5);
  });

  it("vergisst beim Neustart alles und verträgt Choreos ohne Moves", () => {
    const q = new DanceQuality(moves(1000), 0, 45_000);
    q.judge(0, "X", 2250);
    q.settle();
    q.reset();
    q.update(9999);
    expect(q.at(2000)).toBeCloseTo(NEUTRAL, 5);
    const none = new DanceQuality([], 0, 1000);
    none.judge(0, "X", 0);
    none.settle();
    expect(none.at(500)).toBeCloseTo(NEUTRAL, 5);
  });
});

describe("HandPath", () => {
  it("folgt den Händen ohne Verzug und hält an den Enden", () => {
    const path = new HandPath(
      track((t) => t / 1000),
      1000,
      5000,
    );
    const at = { x: 0, y: 0, z: 0 };
    const chest = { x: 0, y: 0, z: 0 };
    path.read(3000, POINT.chest, chest);
    expect(chest.x).toBeCloseTo(3, 2);
    path.read(3000, POINT.leftHand, at);
    expect(at.x).toBeGreaterThan(chest.x);
    path.read(3000, POINT.rightHand, at);
    expect(at.x).toBeLessThan(chest.x);
    path.read(99_000, POINT.chest, chest);
    expect(chest.x).toBeCloseTo(5, 1);
    path.read(-99_000, POINT.chest, chest);
    expect(chest.x).toBeCloseTo(1, 1);
  });

  it("misst, wie lebhaft die Hände sind", () => {
    const path = new HandPath(
      track((t) => t / 1000),
      0,
      5000,
    );
    expect(path.liveliness(1000, 4000)).toBeCloseTo(1, 1);
  });
});

describe("bestSection", () => {
  const still = { liveliness: () => 0 };
  it("findet die am besten getanzte Stelle", () => {
    const good = { at: (t: number) => (t > 60_000 && t < 85_000 ? 1 : 0.3) };
    const s = bestSection(still, good, 5000, 150_000);
    expect(s.fromMs).toBeGreaterThanOrEqual(59_500);
    expect(s.fromMs).toBeLessThanOrEqual(60_500);
    expect(s.toMs - s.fromMs).toBe(25_000);
  });
  it("zieht bei gleicher Wertung die lebhaftere Stelle vor", () => {
    const lively = { liveliness: (t: number) => (t >= 100_000 ? 1.5 : 0.2) };
    expect(bestSection(lively, { at: () => 1 }, 5000, 150_000).fromMs).toBeGreaterThanOrEqual(
      99_000,
    );
  });
  it("nimmt kurze Tänze ganz", () => {
    expect(bestSection(still, { at: () => 1 }, 1000, 9000)).toEqual({ fromMs: 1000, toMs: 9000 });
  });
});

describe("sceneOf", () => {
  const odd = ["#000000", "#FFFFFF", "#808080", "#0000FF", "#123456", "#FFFF00", "#7A0000"];
  const pairs = [
    ...SONG_PALETTES.map((p) => [p.accent, p.secondary] as const),
    ...odd.flatMap((a) => odd.map((b) => [a, b] as const)),
  ];
  it.each(pairs)("hält die Schrift lesbar: %s / %s", (accentColor, secondaryColor) => {
    const s = sceneOf({ accentColor, secondaryColor });
    for (const c of [s.page, ...s.band]) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrast(hexToRgb(SCULPTURE.ink), hexToRgb(s.page))).toBeGreaterThanOrEqual(
      MIN_CONTRAST.text,
    );
  });
  it("trennt Figur und Seite, auch wenn beide Songfarben gleich sind", () => {
    const s = sceneOf({ accentColor: "#0044FF", secondaryColor: "#0055FF" });
    expect(s.page).not.toBe("#0055FF");
    expect(contrast(hexToRgb(s.accent), hexToRgb(s.page))).toBeGreaterThan(2);
  });
  it("Hauptknopf: Weiß auf Violett", () => {
    expect(contrast(hexToRgb(SCULPTURE.light), hexToRgb(SCULPTURE.deep))).toBeGreaterThanOrEqual(
      MIN_CONTRAST.text,
    );
  });
});

describe("titleLines", () => {
  it.each([
    ["Gold in My Pocket", ["Gold in", "My Pocket"]],
    ["Lemonade Skies", ["Lemonade", "Skies"]],
    ["Solo", ["Solo", ""]],
    ["", ["", ""]],
  ])("teilt %s", (title, lines) => expect(titleLines(title)).toEqual(lines));
  it("kürzt überlange Titel", () => {
    for (const line of titleLines(
      "Some Artist - An Extraordinarily Long Song Title (Official Video)",
    ))
      expect(line.length).toBeLessThanOrEqual(18);
  });
});

describe("posterName", () => {
  it("macht aus dem Titel einen Dateinamen", () => {
    expect(posterName("Gold in My Pocket")).toBe("dancebeat-gold-in-my-pocket.png");
    expect(posterName("Übermut & Café!")).toBe("dancebeat-ubermut-cafe.png");
    expect(posterName("東京")).toBe("dancebeat-poster.png");
  });
});
