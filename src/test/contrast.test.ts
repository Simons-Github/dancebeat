import { describe, expect, it } from "vitest";

import { sceneOf } from "@/lib/sculpture/palette";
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
  SCULPTURE,
  SONG_PALETTES,
  TRIM,
} from "@/theme";

const WHITE: Rgb = [255, 255, 255];
const INK = hexToRgb(SCRIM.ink);
const TEXT = hexToRgb(PLASTIC.ink);
const MUTED = hexToRgb(PLASTIC.muted);
const PAGES = [PLASTIC.pageTop, PLASTIC.pageBottom, APP_BACKGROUND].map(hexToRgb);

// Same maths as the color-mix calls in src/styles.css.
const jellyInk = (song: Rgb, share: number = JELLY.ink) =>
  over(song, share, hexToRgb(JELLY.inkBase));
const body = (song: Rgb) =>
  over(hexToRgb(JELLY.dust), JELLY.dustShare, over(song, JELLY.body, WHITE));
/** Any accent an imported choreography may bring. */
const ANY_ACCENT = [...SONG_PALETTES.map((p) => p.accent), "#000000", "#FFFFFF"];

// Rule: text sits on the page, white labels and panels, the display, enamel and silver keys, and on
// the player body only in the song ink.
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

  it.each(SONG_PALETTES.map((p) => p.accent))("song ink on the %s player body", (accent) => {
    const song = hexToRgb(accent);
    const face = body(song);
    for (const surface of [face, over(hexToRgb(JELLY.shade), JELLY.bodyShade, face)]) {
      expect(contrast(jellyInk(song), surface)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
    }
  });

  // Imported choreographies may carry any accent color, so black and white are checked too.
  it.each(ANY_ACCENT)("song ink on the display and the enamel buttons of %s", (accent) => {
    const song = hexToRgb(accent);
    for (const share of [JELLY.lcd, JELLY.candy, JELLY.candyLight]) {
      expect(contrast(jellyInk(song), over(song, share, WHITE))).toBeGreaterThanOrEqual(
        MIN_CONTRAST.text,
      );
    }
  });

  it.each(ANY_ACCENT)("song ink and engraved icons of %s on silver", (accent) => {
    const song = hexToRgb(accent);
    for (const silver of [TRIM.light, TRIM.mid].map(hexToRgb)) {
      expect(contrast(jellyInk(song), silver)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
      expect(contrast(jellyInk(song, JELLY.icon), silver)).toBeGreaterThanOrEqual(
        MIN_CONTRAST.large,
      );
    }
  });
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

const SCENES = [...SONG_PALETTES, { accent: "#000000", secondary: "#FFFFFF" }];
it.each(SCENES)(
  "text, secondary text and the main button on the page of $accent",
  ({ accent, secondary }) => {
    const page = hexToRgb(sceneOf({ accentColor: accent, secondaryColor: secondary }).page);
    for (const text of [TEXT, MUTED, hexToRgb(SCULPTURE.ink)])
      expect(contrast(text, page)).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
    expect(contrast(hexToRgb(SCULPTURE.deep), page)).toBeGreaterThanOrEqual(MIN_CONTRAST.large);
    expect(contrast(WHITE, hexToRgb(SCULPTURE.deep))).toBeGreaterThanOrEqual(MIN_CONTRAST.text);
  },
);
