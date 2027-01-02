import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TitleWall } from "@/components/sculpture/TitleWall";
import { SCULPTURE } from "@/theme";

const band = ["#FFFFFF", "#FF8AC2", "#8A6BFF", "#5FE6FF"];
const look = (root: HTMLElement) =>
  root.querySelector<HTMLElement>("[data-title-wall]")!.dataset["titleWall"];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("zeigt den Titel bei einem Gold Move kurz in Chrom und verschwindet danach wieder", () => {
  const wall = (gold: number | null) => (
    <TitleWall title="Gold on the Glass" band={band} shown={false} gold={gold} />
  );
  const { container, rerender } = render(wall(null));
  expect(look(container)).toBe("off");
  rerender(wall(1));
  expect(look(container)).toBe("gold");
  act(() => void vi.advanceTimersByTime(SCULPTURE.burst.gold * 500));
  // The next one in time keeps it going.
  rerender(wall(2));
  act(() => void vi.advanceTimersByTime(SCULPTURE.burst.gold * 900));
  // An ordinary move follows: the chrome neither stops at once nor stays for good.
  rerender(wall(null));
  expect(look(container)).toBe("gold");
  act(() => void vi.advanceTimersByTime(SCULPTURE.burst.gold * 200));
  expect(look(container)).toBe("off");
});

it("ist reine Dekoration: Screenreader bekommen den Titel vom Bildschirm selbst", () => {
  const { container } = render(<TitleWall title="Solo" band={band} />);
  expect(look(container)).toBe("tone");
  expect(container.firstElementChild).toHaveAttribute("aria-hidden");
});
