import { describe, expect, it } from "vitest";

import {
  groundTruthLandmarks,
  projectPoint,
  rotate,
  type Camera,
} from "../../scripts/tracker/camera";
import {
  addErrors,
  emptyErrors,
  liveSamples,
  playThrough,
  quantile,
  referenceChoreo,
  type TimedAngles,
} from "../../scripts/tracker/metrics";

const camera: Camera = {
  name: "test",
  size: [200, 100],
  matrix: [
    [100, 0, 100],
    [0, 100, 50],
    [0, 0, 1],
  ],
  distortions: [0, 0, 0, 0, 0],
  rotation: [0, 0, 0],
  translation: [0, 0, 10],
};

describe("tracker bench camera", () => {
  it("rotates with a Rodrigues vector", () => {
    const [x, y, z] = rotate([0, 0, Math.PI / 2], [1, 0, 0]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1);
    expect(z).toBeCloseTo(0);
  });

  it("projects with intrinsics and radial distortion", () => {
    expect(projectPoint(camera, [1, 2, 0])).toEqual([110, 70]);
    const distorted = { ...camera, distortions: [1, 0, 0, 0, 0] };
    // x = 0.1, y = 0.2, factor 1 + r² = 1.05
    const [u, v] = projectPoint(distorted, [1, 2, 0])!;
    expect(u).toBeCloseTo(110.5);
    expect(v).toBeCloseTo(71);
    expect(projectPoint(camera, [0, 0, -20])).toBeNull();
  });

  it("maps COCO joints to MediaPipe landmarks and leaves the rest invisible", () => {
    const joints = Array.from({ length: 17 }, () => null as [number, number, number] | null);
    joints[5] = [0, 0, 0];
    const lm = groundTruthLandmarks(camera, joints);
    expect(lm[11]).toEqual([0.5, 0.5, 1]);
    expect(lm[12]).toEqual([0, 0, 0]);
    expect(lm).toHaveLength(33);
  });
});

const series = (stepMs: number, count: number, elbow = (_: number) => 0): TimedAngles[] =>
  Array.from({ length: count }, (_, i) => ({
    timeMs: i * stepMs,
    angles: { leftShoulder: 90, rightShoulder: 90, leftElbow: elbow(i), rightElbow: 0 },
  }));

describe("tracker bench metrics", () => {
  it("scores the newest frame at least 100 ms after the last one", () => {
    expect(liveSamples(series(40, 8)).map((s) => s.timeMs)).toEqual([0, 120, 240]);
  });

  it("gives PERFECT for a player that equals the reference", () => {
    const truth = series(1000 / 30, 150);
    const result = playThrough(referenceChoreo(truth, 120, 5000), liveSamples(truth));
    expect(result.judged).toBeGreaterThan(5);
    expect(result.counts.PERFECT).toBe(result.judged);
  });

  it("counts angle errors and missing angles against the mocap frame of the sample", () => {
    const truth = series(100, 3, (i) => i * 10);
    const errors = emptyErrors();
    addErrors(
      errors,
      [
        { timeMs: 100, angles: { leftElbow: 15 } },
        { timeMs: 200, angles: null },
      ],
      truth,
      10,
    );
    expect(errors["leftElbow"]).toEqual({ abs: [5], signed: [5], missing: 1, total: 2 });
    expect(errors["rightElbow"]!.missing).toBe(2);
    expect(quantile([1, 2, 3, 10], 0.5)).toBe(2.5);
  });
});
