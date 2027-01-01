import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Guards the committed benchmark numbers (docs/benchmark): the report must say what the result
// files say.
const dir = path.resolve(__dirname, "../../docs/benchmark");
const read = (file: string) => readFileSync(path.join(dir, file), "utf8");
// Table padding and line breaks are the formatter's business.
const report = read("README.md").replace(/\s+/g, " ");
const results = JSON.parse(read("results.json"));
const movement = JSON.parse(read("movement-check.json"));
const mocap = JSON.parse(read("sequence-mocap.json"));
const imported = JSON.parse(read("sequence.json"));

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

  it("quotes the sequence matching of imported moves", () => {
    const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(3)}`;
    const cell = (c: { value: number; low: number; high: number }) =>
      `${signed(c.value)} (${signed(c.low)} to ${signed(c.high)})`;
    for (const [label, key] of [
      ["gap right − other choreography", "gapWrong"],
      ["gap right − half a beat late", "gapLate"],
      ["ratio of the right choreography", "right"],
    ] as const)
      expect(report).toContain(
        `| ${label} | ${cell(mocap.change[key])} | ${cell(imported.fresh.change[key])} |`,
      );
  });
});
