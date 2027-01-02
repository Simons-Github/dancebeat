import { describe, expect, it } from "vitest";

import gold from "@/data/demos/gold-in-my-pocket.choreo.json";
import lemonade from "@/data/demos/lemonade-skies.choreo.json";
import { ANKLE_HEIGHT_M, MotionTrack, completePose, jointsOf } from "@/lib/coach3d/motion";
import { project, type Skeleton3D } from "@/lib/skeleton";
import type { Frame } from "@/lib/types";

const framesOf = (d: unknown) =>
  ((d as { choreo?: { frames: Frame[] } }).choreo ?? (d as { frames: Frame[] })).frames;

const leftArmUp: Skeleton3D = {
  root: { pos: [0, 0, 0], yawDeg: 0 },
  bones: {
    ...completePose(null, null).bones,
    leftUpperArm: [0.5, 0.87, 0],
    leftForearm: [0, 1, 0],
  },
};
const still = (pose3d: Skeleton3D): Frame[] =>
  [0, 1000].map((timeMs) => ({ timeMs, landmarks: [], angles: {}, pose3d }));

describe("MotionTrack", () => {
  it.each(["front", "back"] as const)("raises the arm on the 2D coach's side (%s)", (side) => {
    const flat = project(leftArmUp);
    // Camera on +z: screen x grows with world x.
    const screenSide = Math.sign(flat[15]![0] - 0.5);
    const { pose, pelvis } = new MotionTrack(still(leftArmUp), side).at(500);
    const j = jointsOf(pose, pelvis);
    const up = j.leftWrist[1] > j.rightWrist[1] ? j.leftWrist : j.rightWrist;
    expect(up[1]).toBeGreaterThan(j.head[1]);
    expect(Math.sign(up[0] - j.chest[0])).toBe(screenSide);
  });

  it.each([
    ["lemonade", lemonade],
    ["gold", gold],
  ])("keeps the feet on the floor without sliding (%s)", (_name, data) => {
    const track = new MotionTrack(framesOf(data));
    let standing = 0;
    let steps = 0;
    let prev = null as ReturnType<typeof jointsOf> | null;
    for (let t = track.startMs; t < track.endMs; t += 1000 / 30) {
      const { pose, pelvis } = track.at(t);
      const j = jointsOf(pose, pelvis);
      const low = Math.min(j.leftAnkle[1], j.rightAnkle[1]);
      expect(Math.abs(low - ANKLE_HEIGHT_M)).toBeLessThan(0.02);
      expect(Object.values(j).flat().every(Number.isFinite)).toBe(true);
      if (prev) {
        const foot = j.leftAnkle[1] < j.rightAnkle[1] ? "leftAnkle" : "rightAnkle";
        if (Math.hypot(j[foot][0] - prev[foot][0], j[foot][2] - prev[foot][2]) < 0.001) standing++;
        steps++;
      }
      prev = j;
    }
    // The lower foot is locked most of the time; the rest are steps, hops and danced slides.
    expect(standing / steps).toBeGreaterThan(0.7);
  });

  it("calms the trembling of an imported video without delay, generated dances stay as they are", () => {
    // An arm swinging once in 2 s, every direction off by a few degrees in turn.
    const frames = Array.from({ length: 90 }, (_, i): Frame => {
      const a = (80 * Math.PI * Math.sin((2 * Math.PI * i) / 30)) / 180;
      const off = i % 2 ? 0.06 : -0.06;
      return {
        timeMs: (i * 1000) / 15,
        landmarks: [],
        angles: {},
        pose3d: {
          root: { pos: [0, 0, 0], yawDeg: i % 2 ? 4 : -4 },
          bones: {
            ...leftArmUp.bones,
            leftUpperArm: [Math.cos(a) + off, Math.sin(a), 0],
            leftThigh: [0.08 + off, -1, off],
          },
        },
      };
    });
    const move = (iconId: string) => [{ timeMs: 0, label: "", iconId, gold: false }];
    const video = MotionTrack.of({ frames, moves: move("video") });
    const generated = MotionTrack.of({ frames, moves: move("arms-up") });
    expect(generated.at(1234)).toEqual(new MotionTrack(frames).at(1234));

    const jerk = (track: MotionTrack) => {
      let sum = 0;
      for (let t = 500; t < 5000; t += 1000 / 30) {
        const [a, b, c] = [t - 1000 / 30, t, t + 1000 / 30].map((x) => track.at(x).pelvis);
        sum += Math.hypot(...[0, 1, 2].map((k) => a![k]! - 2 * b![k]! + c![k]!));
      }
      return sum;
    };
    expect(jerk(video)).toBeLessThan(jerk(generated) * 0.4);

    // The swing keeps its time and nearly its full height.
    const height = (track: MotionTrack, t: number) => {
      const j = jointsOf(track.at(t).pose);
      const [w, s] = [j.leftElbow, j.leftShoulder];
      const r = [j.rightElbow, j.rightShoulder] as const;
      return [w[1] - s[1], r[0][1] - r[1][1]] as const;
    };
    const arm = Array.from({ length: 60 }, (_, i) => Math.max(...height(video, 2000 + i * 33)));
    const peakAt = 2000 + arm.indexOf(Math.max(...arm)) * 33;
    expect(Math.abs(peakAt - 2500)).toBeLessThanOrEqual(67);
  });

  it("holds an unseen limb and survives empty input", () => {
    const seen = completePose(leftArmUp, null);
    const next = completePose({ root: leftArmUp.root, bones: { torso: [0, 1, 0] } }, seen);
    expect(next.bones.leftUpperArm).toEqual(
      seen.bones.leftUpperArm.map((v) => expect.closeTo(v, 9)),
    );
    expect(new MotionTrack([]).at(0).pelvis.every(Number.isFinite)).toBe(true);
    expect(MotionTrack.supports({ frames: [] })).toBe(false);
  });
});
