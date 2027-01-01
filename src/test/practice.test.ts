import { afterEach, describe, expect, it } from "vitest";

import lemonade from "@/data/demos/lemonade-skies.choreo.json";
import { MatchGlow } from "@/lib/coach3d/match";
import { completePose, MotionTrack } from "@/lib/coach3d/motion";
import { PaceMeter } from "@/lib/coach3d/pace";
import { createRigPose, poseRig } from "@/lib/coach3d/rig";
import { RunRecorder, smoothPoses } from "@/lib/game/recording";
import { groupLetter, LEARNED_RATIO, passRange, ratePass } from "@/lib/lesson/practice";
import { clearPractice, learnedShare, practiceBest, savePractice } from "@/lib/lesson/progress";
import { lessonSections } from "@/lib/lesson/sections";
import { frameAt } from "@/lib/pose";
import { rotateYaw, type Skeleton3D, type Vec3 } from "@/lib/skeleton";
import type { Choreography } from "@/lib/types";
import { Vector3 } from "three";

const choreo = ((lemonade as { choreo?: unknown }).choreo ?? lemonade) as unknown as Choreography;
const sections = lessonSections(choreo);
const section = sections[2]!;
const dance = (from: number, to: number, late = 0) =>
  Array.from({ length: Math.floor((to - from) / 50) }, (_, i) => {
    const timeMs = from + i * 50;
    return { timeMs, angles: frameAt(choreo.frames, timeMs - late)?.angles ?? null };
  });

afterEach(() => localStorage.clear());

describe("practice pass", () => {
  it("starts four beats early and ends after the last move's window", () => {
    const r = passRange({ startMs: 4000, endMs: 8000 }, 120);
    expect(r.fromMs).toBe(2000);
    expect(r.toMs).toBeGreaterThan(8000);
  });

  it("the coach's own movement is learned, an unseen player is not judged", () => {
    const { fromMs, toMs } = passRange(section, choreo.bpm);
    expect(ratePass(choreo, section, dance(fromMs, toMs), "normal").ratio).toBeGreaterThan(0.95);
    expect(ratePass(choreo, section, [], "normal")).toEqual({ ratio: null, focus: null });
    const unseen = dance(fromMs, toMs).map((s) => ({ ...s, angles: null }));
    expect(ratePass(choreo, section, unseen, "normal").ratio).toBeNull();
  });

  it("standing still is not learned", () => {
    const { fromMs, toMs } = passRange(section, choreo.bpm);
    const pose = frameAt(choreo.frames, section.startMs)!.angles;
    const still = dance(fromMs, toMs).map((s) => ({ ...s, angles: pose }));
    expect(ratePass(choreo, section, still, "normal").ratio!).toBeLessThan(LEARNED_RATIO);
  });

  it("names groups A to Z, then A1", () => {
    expect([0, 1, 25, 26].map((group) => groupLetter({ group }))).toEqual(["A", "B", "Z", "A1"]);
  });
});

describe("practice progress", () => {
  const parts = [0, 1, 0].map((group, index) => ({
    index,
    group,
    startMs: index * 4000,
    endMs: (index + 1) * 4000,
    moves: 8,
    difficulty: 0.5,
  })) as unknown as typeof sections;

  it("keeps the best pass and shares it with repeats of the same movement", () => {
    savePractice("s", parts, 0, 0.7);
    savePractice("s", parts, 2, 0.4);
    expect(practiceBest("s", parts)).toEqual([0.7, null, 0.7]);
    expect(learnedShare(practiceBest("s", parts))).toBeCloseTo(2 / 3);
    expect(practiceBest("other", parts)).toEqual([null, null, null]);
    clearPractice("s");
    expect(practiceBest("s", parts)).toEqual([null, null, null]);
  });

  it("ignores broken storage", () => {
    for (const bad of ["{", '{"s":{"0":7}}', "[]", '"x"']) {
      localStorage.setItem("dancebeat.practice", bad);
      expect(practiceBest("s", parts)).toEqual([null, null, null]);
    }
  });
});

describe("recording of a round", () => {
  const pose = (x: number, yawDeg = 0): Skeleton3D => ({
    root: { pos: [0, 0, 0], yawDeg },
    bones: { torso: [x, Math.sqrt(1 - x * x), 0] },
  });

  it("needs a seen player and keeps time increasing", () => {
    const r = new RunRecorder();
    r.push(0, null, null);
    expect(r.finish("s")).toBeNull();
    r.push(100, { leftElbow: 90 }, null);
    r.push(50, { leftElbow: 10 }, null);
    r.push(NaN, { leftElbow: 10 }, null);
    const run = r.finish("s")!;
    expect(run.samples.map((s) => s.timeMs)).toEqual([0, 100]);
    expect(run.frames).toEqual([]);
    r.reset();
    expect(r.finish("s")).toBeNull();
  });

  it("averages jitter, across the 180° turn too, and never fills gaps", () => {
    const out = smoothPoses([
      { timeMs: 0, pose: pose(0.1, 179) },
      { timeMs: 40, pose: pose(-0.1, -179) },
      { timeMs: 80, pose: null },
    ]);
    expect(out.map((f) => f.timeMs)).toEqual([0, 40]);
    const p = out[0]!.pose3d as Skeleton3D;
    expect(Math.abs(p.root.yawDeg)).toBeCloseTo(180);
    expect(p.bones.torso![0]).toBeCloseTo(0);
    expect(p.bones.leftThigh).toBeUndefined();
  });
});

describe("joint lights", () => {
  const settle = (g: MatchGlow) => {
    for (let i = 0; i < 80; i++) g.next();
    return g.next();
  };

  it("light the mirrored joint in front, the same one from behind, and only on a match", () => {
    const coach = { leftElbow: 90, leftKnee: 180 };
    const player = { leftElbow: 100, leftKnee: 120 };
    const front = new MatchGlow("front");
    front.update(player, coach);
    expect(settle(front).rightElbow).toBeGreaterThan(0.9);
    expect(settle(front).leftElbow).toBe(0);
    expect(settle(front).rightKnee).toBe(0);
    const back = new MatchGlow("back");
    back.update(player, coach);
    expect(settle(back).leftElbow).toBeGreaterThan(0.9);
    back.update(null, coach);
    expect(settle(back).leftElbow).toBeLessThan(0.01);
  });
});

describe("PaceMeter", () => {
  const run = (gap: number, frames: number, m = new PaceMeter()) =>
    Array.from({ length: frames }, (_, i) => m.tooSlow(1000 + i * gap)).filter(Boolean).length;

  it("reports a slow device once and a fast one never", () => {
    expect(run(33, 1000)).toBe(1);
    expect(run(17, 1000)).toBe(0);
    expect(run(33, 60)).toBe(0);
  });

  it("does not take a pause for slow frames", () => {
    const m = new PaceMeter();
    let t = 0;
    let slow = false;
    for (let i = 0; i < 600; i++) slow ||= m.tooSlow((t += i % 50 === 0 ? 5000 : 17));
    expect(slow).toBe(false);
  });
});

describe("rig", () => {
  const LIMBS = [
    ["leftUpperArm", [1, 0, 0]],
    ["leftForearm", [1, 0, 0]],
    ["rightUpperArm", [-1, 0, 0]],
    ["rightForearm", [-1, 0, 0]],
    ["leftThigh", [0, -1, 0]],
    ["leftShin", [0, -1, 0]],
    ["rightThigh", [0, -1, 0]],
    ["rightShin", [0, -1, 0]],
  ] as const;

  it("turns every limb exactly as the source pose (< 1°)", () => {
    const track = new MotionTrack(choreo.frames);
    const out = createRigPose();
    let worst = 0;
    for (let t = track.startMs; t < track.endMs; t += 250) {
      const sample = track.at(t);
      poseRig(out, sample);
      for (const [id, rest] of LIMBS) {
        const limb = new Vector3(...rest).applyQuaternion(out[id].rot);
        const want = new Vector3(...rotateYaw(sample.pose.bones[id], sample.pose.yawDeg));
        worst = Math.max(worst, (limb.angleTo(want) * 180) / Math.PI);
      }
    }
    expect(worst).toBeLessThan(1);
  });

  it("stands upright without any known bone", () => {
    const pose = completePose(null, null);
    const pelvis: Vec3 = [0, 0.9, 0];
    const out = createRigPose();
    poseRig(out, { pose, pelvis });
    for (const { pos, rot } of Object.values(out))
      expect([...pos.toArray(), ...rot.toArray()].every(Number.isFinite)).toBe(true);
    expect(out.head.pos.y).toBeGreaterThan(out.pelvis.pos.y);
  });
});
