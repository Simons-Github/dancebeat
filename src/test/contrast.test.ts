import { describe, expect, it } from "vitest";

import { contrast, hexToRgb, over, type Rgb } from "@/lib/contrast";
import {
  APP_BACKGROUND,
  GAME,
  JELLY,
  MIN_CONTRAST,
  NIGHT as NIGHT_HEX,
  PLASTIC,
  PAPER,
  SCRIM,
  SONG_PALETTES,
} from "@/theme";

const WHITE: Rgb = [255, 255, 255];
const INK = hexToRgb(SCRIM.ink);
const TEXT = hexToRgb(PLASTIC.ink);
const MUTED = hexToRgb(PLASTIC.muted);
const PAGES = [PLASTIC.pageTop, PLASTIC.pageBottom, APP_BACKGROUND].map(hexToRgb);

// Rule: text never sits directly on saturated song-colored plastic (ink on violet is below 4.5:1),
// only on the page, white labels and panels, the LCD and candy buttons.
describe("text on light plastic", () => {
  it("ink and secondary text on the page and on panels", () => {
    for (const page of PAGES) {
      for (const surface of [page, over(WHITE, PLASTIC.panel, page)]) {
        expect(contrast(TEXT, surface)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
        expect(contrast(MUTED, surface)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
      }
      expect(
        contrast(hexToRgb(PLASTIC.amber), over(WHITE, PLASTIC.panel, page)),
      ).toBeGreaterThanOrEqual(MIN_CONTRAST.large);
    }
  });

  it.each(SONG_PALETTES.map((p) => p.accent))("ink and secondary text on the %s page", (accent) => {
    const page = over(hexToRgb(accent), JELLY.page, WHITE);
    expect(contrast(TEXT, page)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
    expect(contrast(MUTED, page)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
  });

  it.each(SONG_PALETTES.map((p) => p.accent))("song ink on the %s jelly body", (accent) => {
    const song = hexToRgb(accent);
    const ink = over(song, JELLY.ink, hexToRgb(JELLY.inkBase));
    expect(contrast(ink, over(song, JELLY.body, WHITE))).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
  });

  // Imported choreographies may carry any accent color, so black and white are checked too.
  it.each([...SONG_PALETTES.map((p) => p.accent), "#000000", "#FFFFFF"])(
    "song ink on the display and the candy buttons of %s",
    (accent) => {
      const song = hexToRgb(accent);
      const ink = over(song, JELLY.ink, hexToRgb(JELLY.inkBase));
      for (const share of [JELLY.lcd, JELLY.candy]) {
        expect(contrast(ink, over(song, share, WHITE))).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
      }
    },
  );
});

it("paper text on the night of the game screen", () => {
  expect(contrast(hexToRgb(PAPER), hexToRgb(NIGHT_HEX))).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
});

describe.each(SONG_PALETTES)("gameplay HUD on $accent", ({ accent }) => {
  // Worst case behind the HUD: a white camera picture under the song tint, no vignette.
  const camera = over(hexToRgb(accent), GAME.tint, WHITE);
  const hud = over(INK, GAME.hudScrim, camera);

  it("score, combo, countdown and hints on the HUD scrim", () => {
    expect(contrast(WHITE, hud)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
  });
});
