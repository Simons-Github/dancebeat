import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import gold from "@/data/demos/gold-in-my-pocket.choreo.json";
import { REST, RIG, type RigBone } from "@/lib/coach3d/body";
import { parseCoachModel } from "@/lib/coach3d/model";
import { MotionTrack } from "@/lib/coach3d/motion";
import { createRigPose, poseRig } from "@/lib/coach3d/rig";
import { prepareBody, sharedModel } from "@/lib/coach3d/sharedBody";
import { Swing } from "@/lib/coach3d/swing";
import type { Frame } from "@/lib/types";
import { COACH3D } from "@/theme";

const file = readFileSync("public/coach/coach.glb");
const data = () => new Uint8Array(file).buffer;
const model = await parseCoachModel(data());

describe("coach model", () => {
  it("stays small enough for a phone", () => {
    const triangles = model.parts.reduce((n, p) => n + p.geometry.index!.count / 3, 0);
    expect(triangles).toBeLessThanOrEqual(40_000);
    expect(file.byteLength).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  it("has a look for every material and weights that add up to one", () => {
    for (const { name, geometry } of model.parts) {
      expect(Object.keys(COACH3D.model)).toContain(name);
      const w = geometry.getAttribute("skinWeight");
      for (let i = 0; i < w.count; i++)
        expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 1);
    }
  });

  it("has the joints of the app's skeleton", () => {
    const own: RigBone[] = ["pelvis", "chest", "head"];
    for (const s of ["left", "right"] as const)
      own.push(`${s}UpperArm`, `${s}Forearm`, `${s}Hand`, `${s}Thigh`, `${s}Shin`, `${s}Foot`);
    for (const bone of own)
      model.rest[bone].forEach((v, i) => expect(v).toBeCloseTo(REST[bone][i]!, 3));
    expect(Object.keys(model.rest).sort()).toEqual([...RIG].sort());
  });

  it("points arms and legs like the source pose (under 1°)", () => {
    const frames = gold as unknown as { choreo?: { frames: Frame[] }; frames: Frame[] };
    const track = new MotionTrack(frames.choreo?.frames ?? frames.frames);
    const out = createRigPose();
    for (let t = track.startMs; t < track.endMs; t += 500) {
      const j = poseRig(out, track.at(t), model.rest);
      for (const s of ["left", "right"] as const) {
        const segments = [
          [`${s}UpperArm`, `${s}Forearm`, j[`${s}Shoulder`], j[`${s}Elbow`]],
          [`${s}Forearm`, `${s}Hand`, j[`${s}Elbow`], j[`${s}Wrist`]],
          [`${s}Thigh`, `${s}Shin`, j[`${s}Hip`], j[`${s}Knee`]],
          [`${s}Shin`, `${s}Foot`, j[`${s}Knee`], j[`${s}Ankle`]],
        ] as const;
        for (const [bone, child, from, to] of segments) {
          // The bone's rest direction, turned as the skin turns it.
          const drawn = new Vector3(...model.rest[child])
            .sub(new Vector3(...model.rest[bone]))
            .applyQuaternion(out[bone].rot);
          const source = new Vector3(...to).sub(new Vector3(...from));
          expect((drawn.angleTo(source) * 180) / Math.PI).toBeLessThan(1);
        }
      }
    }
  });
});

describe("Swing", () => {
  const pivot = new Vector3(0, 1, 0);
  const below = new Vector3(0, 0.8, 0);
  const aside = new Vector3(0.2, 1, 0);

  it("trails after a turn and settles", () => {
    const swing = new Swing(140, 11, 0.5);
    swing.step(pivot, below, 1 / 60);
    const first = swing.step(pivot, aside, 1 / 60);
    const trail = 2 * Math.acos(Math.min(1, Math.abs(first.w)));
    expect(trail).toBeGreaterThan(0.1);
    expect(trail).toBeLessThanOrEqual(0.501);
    let last = first;
    for (let i = 0; i < 180; i++) last = swing.step(pivot, aside, 1 / 60);
    expect(Math.abs(last.w)).toBeCloseTo(1, 4);
  });

  it("starts from rest after a jump in time", () => {
    const swing = new Swing(140, 11, 0.5);
    swing.step(pivot, below, 1 / 60);
    expect(Math.abs(swing.step(pivot, aside, 5).w)).toBeCloseTo(1, 6);
  });
});

describe("prepareBody", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls back without the model and loads it at the next try", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 404 })));
    await prepareBody();
    expect(sharedModel()).toBeNull();
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(data())));
    await prepareBody();
    expect(sharedModel()?.parts.length).toBeGreaterThan(0);
  });
});
