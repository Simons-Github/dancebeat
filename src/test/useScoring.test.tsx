import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useScoring } from "@/hooks/useScoring";

import { makeChoreo } from "./fixtures";

describe("useScoring", () => {
  it("wertet Stillstehen im Spiel als X, wo die Choreo sich bewegt", () => {
    // Moves 3 and 5 ask for the pose the player holds, after the choreography has moved.
    const choreo = makeChoreo([10, 170, 10, 170, 10].map((a) => ({ la: a, ra: a })));
    const { result } = renderHook(() => useScoring(choreo, "normal"));
    act(() => {
      const pose = { ...choreo.frames[0]!.angles };
      for (let t = 0; t <= 8000; t += 100) result.current.sample(t, pose);
    });
    const snap = result.current.getSnapshot()!;
    expect(snap.judged).toBe(5);
    // Without the check moves 1, 3 and 5 would be PERFECT; only move 1 has no movement before it.
    expect(snap.counts.PERFECT).toBe(1);
    expect(snap.counts.X).toBe(4);
  });

  it("wertet importierte Videos im Spiel nach dem Verlauf, generierte Choreos nach der Pose", () => {
    const base = makeChoreo(
      Array.from({ length: 17 }, (_, i) => (i % 2 ? { la: 170, ra: 170 } : { la: 20, ra: 20 })),
    );
    // Right pose at every move, but the opposite of the way there: the arms move, just wrongly.
    const perfect = (iconId: string) => {
      const moves = base.moves.filter((_, i) => i >= 2 && i < 16 && i % 2 === 0);
      const choreo = { ...base, moves: moves.map((m) => ({ ...m, iconId })) };
      const { result } = renderHook(() => useScoring(choreo, "normal"));
      act(() => {
        for (let t = 0; t <= 9000; t += 100) {
          const atMove = t % 1000 === 0;
          const pose = { ...base.frames[0]!.angles };
          if (!atMove) Object.assign(pose, { leftShoulder: -120, rightShoulder: -120 });
          result.current.sample(t, pose);
        }
      });
      return result.current.getSnapshot()!.counts.PERFECT;
    };
    expect(perfect("arms-up")).toBe(7);
    expect(perfect("video")).toBe(0);
  });
});
