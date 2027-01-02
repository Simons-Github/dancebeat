import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ComboCount } from "@/components/play/ComboCount";
import { RatingWall } from "@/components/play/RatingWall";
import { coverPose, coverTimeMs } from "@/lib/sculpture/covers";
import { makeSong } from "./fixtures";

afterEach(cleanup);

describe("RatingWall", () => {
  const word = (rating: "PERFECT" | "X", gold: boolean) => {
    render(<RatingWall judgement={{ id: 1, rating, gold } as never} />);
    return document.querySelector("[data-rating-wall]")!;
  };

  it("shows the rating as a word", () => {
    expect(word("PERFECT", false)).toHaveTextContent("PERFECT");
  });

  it("leaves a gold hit to the chrome title, but reads it out", () => {
    const hit = word("PERFECT", true);
    expect(hit).toHaveTextContent("YEAH!");
    expect(hit).toHaveClass("sr-only");
    cleanup();
    // Both leave the title dark.
    expect(word("X", true)).not.toHaveClass("sr-only");
    cleanup();
    expect(word("OK" as "X", true)).not.toHaveClass("sr-only");
  });
});

describe("ComboCount", () => {
  it("appears from two in a row", () => {
    render(<ComboCount combo={1} />);
    expect(screen.queryByTestId("combo")).toBeNull();
    cleanup();
    render(<ComboCount combo={12} />);
    expect(screen.getByRole("img", { name: "Combo 12" })).toBeInTheDocument();
  });
});

describe("cover of a song", () => {
  const move = (timeMs: number, gold = false) => ({ timeMs, gold, label: "a", iconId: "a" });

  it("takes the first gold move, otherwise the middle one", () => {
    expect(coverTimeMs({ moves: [move(1), move(2, true), move(3, true)] })).toBe(2);
    expect(coverTimeMs({ moves: [move(1), move(2), move(3)] })).toBe(2);
    expect(coverTimeMs({ moves: [] })).toBeNull();
  });

  it("has no dancer without 3D poses", () => {
    expect(coverPose(makeSong().choreo)).toBeNull();
  });
});
