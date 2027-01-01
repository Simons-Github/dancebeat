import { readFileSync } from "node:fs";
import { Matrix4, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import gold from "@/data/demos/gold-in-my-pocket.choreo.json";
import { blinkAt, cheerAt, cheerStart } from "@/lib/coach3d/face";
import { isGreatMove } from "@/lib/game/popup";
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

  it("moves something with every bone that swings", () => {
    const used = new Set<RigBone>();
    for (const { geometry } of model.parts) {
      const index = geometry.getAttribute("skinIndex");
      const weight = geometry.getAttribute("skinWeight");
      for (let i = 0; i < index.count; i++)
        for (let k = 0; k < 4; k++)
          if (weight.getComponent(i, k) > 0.5) used.add(RIG[index.getComponent(i, k)]!);
    }
    for (const bone of ["leftBun", "rightBun", "leftStrand", "rightStrand"] as const)
      expect(used).toContain(bone);
  });

  it("has lids that come down when they close", () => {
    const { geometry } = model.parts.find((p) => p.name === "lid")!;
    const closing = geometry.morphAttributes.position![0]!;
    let down = 0;
    for (let i = 0; i < closing.count; i++) {
      expect(closing.getY(i)).toBeLessThan(0.002);
      down = Math.min(down, closing.getY(i));
    }
    expect(down).toBeLessThan(-0.012);
  });

  it("can beam: a few vertices around the mouth move a little", () => {
    const { geometry } = model.parts.find((p) => p.name === "mouth")!;
    const shape = geometry.morphAttributes.position![0]!;
    let far = 0;
    for (let i = 0; i < shape.count; i++)
      far = Math.max(far, Math.hypot(shape.getX(i), shape.getY(i), shape.getZ(i)));
    expect(far).toBeGreaterThan(0.005);
    expect(far).toBeLessThan(0.03);
  });

  it("binds the A-posed mesh onto the skeleton", () => {
    // At rest a bone sits at its joint, unturned: sleeves must lie level, trousers must hang.
    const moved = RIG.map((b) =>
      new Matrix4().makeTranslation(...model.rest[b]).multiply(model.bind[b]),
    );
    const found = { forearm: 0, shin: 0 };
    for (const { geometry } of model.parts) {
      const position = geometry.getAttribute("position");
      const index = geometry.getAttribute("skinIndex");
      const weight = geometry.getAttribute("skinWeight");
      for (let i = 0; i < position.count; i++) {
        const p = new Vector3();
        for (let k = 0; k < 4; k++)
          p.addScaledVector(
            new Vector3()
              .fromBufferAttribute(position, i)
              .applyMatrix4(moved[index.getComponent(i, k)]!),
            weight.getComponent(i, k),
          );
        const main = RIG[index.getX(i)]!;
        if (weight.getX(i) < 0.9) continue;
        const side = main.startsWith("left") ? 1 : -1;
        if (main.endsWith("Forearm")) {
          found.forearm++;
          expect(side * p.x).toBeGreaterThan(REST.leftForearm[0] - 0.08);
          expect(Math.hypot(p.y - REST.leftForearm[1], p.z)).toBeLessThan(0.14);
        }
        if (main.endsWith("Shin")) {
          found.shin++;
          expect(p.y).toBeLessThan(REST.leftShin[1] + 0.1);
          expect(Math.hypot(p.x - side * REST.leftShin[0], p.z)).toBeLessThan(0.22);
        }
      }
    }
    expect(found.forearm).toBeGreaterThan(100);
    expect(found.shin).toBeGreaterThan(100);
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
    // jsdom cannot decode pictures.
    vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 1, height: 1 }));
    await prepareBody();
    expect(sharedModel()?.parts.length).toBeGreaterThan(0);
  });
});

describe("blinkAt", () => {
  const samples = Array.from({ length: 3000 }, (_, i) => blinkAt(i * 10));

  it("keeps the eyes open most of the time and closes them fully now and then", () => {
    expect(Math.min(...samples)).toBe(0);
    expect(Math.max(...samples)).toBe(1);
    expect(samples.filter((v) => v > 0).length / samples.length).toBeLessThan(0.1);
  });

  it("can be shifted, so that two figures do not blink together", () => {
    expect(blinkAt(70)).toBe(1);
    expect(blinkAt(70, 1000)).toBe(0);
  });
});

describe("cheerAt", () => {
  it("rises, holds and fades after a great move", () => {
    expect(cheerAt(-1)).toBe(0);
    expect(cheerAt(Infinity)).toBe(0);
    expect(cheerAt(75)).toBeCloseTo(0.5);
    expect(cheerAt(600)).toBe(1);
    expect(cheerAt(3000)).toBe(0);
  });

  it("goes on from where it is when the next great move follows", () => {
    for (const since of [75, 600, 2000]) {
      const again = cheerStart(since, 0);
      expect(cheerAt(since - again)).toBeCloseTo(cheerAt(since));
      expect(cheerAt(since + 50 - again)).toBeGreaterThanOrEqual(cheerAt(since));
    }
  });

  it("is meant for PERFECT and for gold moves that were hit", () => {
    expect(isGreatMove("PERFECT", false)).toBe(true);
    expect(isGreatMove("GOOD", true)).toBe(true);
    expect(isGreatMove("GOOD", false)).toBe(false);
    expect(isGreatMove("X", true)).toBe(false);
  });
});
