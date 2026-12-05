import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Guards the committed benchmark numbers (docs/benchmark): the report must say what the result
// files say, and the game must follow the recorded decision.
const dir = path.resolve(__dirname, "../../docs/benchmark");
const read = (file: string) => readFileSync(path.join(dir, file), "utf8");
// Table padding and line breaks are the formatter's business.
const report = read("README.md").replace(/\s+/g, " ");
const results = JSON.parse(read("results.json"));
const movement = JSON.parse(read("movement-check.json"));
const sequence = JSON.parse(read("scoring-change.json"));

describe("benchmark report", () => {
  it("quotes the tracker accuracy of the result file", () => {
    const test = results.summaries["test/front-lite"];
    expect(report).toContain(`Median joint angle error ${test.median.toFixed(1)}°`);
    expect(report).toContain(`${Math.round(100 * test.own.share.PERFECT)} % of the moves`);
    expect(report).toContain(
      `ratio of ${test.otherDancer.ratio.toFixed(2)}, a different choreography`,
    );
  });

  it("quotes the latency of the result file", () => {
    for (const [name, label] of [
      ["lite GPU", "lite, GPU"],
      ["full CPU", "full, CPU"],
    ] as const) {
      const l = results.latency[name];
      expect(report).toContain(`| ${label} | ${l.median.toFixed(1)} ms | ${l.p95.toFixed(1)} ms |`);
    }
  });

  it("quotes the movement check per split", () => {
    const row = (key: string) =>
      ["dev", "test", "fresh"].map((s) => movement[s][key].still.toFixed(2)).join(" | ");
    expect(report).toContain(`| standing still, today | ${row("today")} |`);
    expect(report).toContain(`| standing still, with the check | ${row("checked")} |`);
  });

  it("keeps the game's rule unless every criterion was met", async () => {
    expect(sequence.test.criteria.every(Boolean)).toBe(false);
    expect(movement.fresh.criteria.every(Boolean)).toBe(false);
    const { Scorer } = await import("@/lib/scorer");
    const { makeChoreo } = await import("./fixtures");
    const choreo = makeChoreo([
      { la: 90, ra: 90 },
      { la: 170, ra: 170 },
      { la: 20, ra: 20 },
    ]);
    const scorer = new Scorer(choreo);
    for (let t = 0; t <= 4000; t += 100) scorer.sample(t, scorer.target(0)!);
    // A motionless player still scores: the movement check is off.
    expect(scorer.snapshot().counts.PERFECT).toBeGreaterThan(0);
  });
});
