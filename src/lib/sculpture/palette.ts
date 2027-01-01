import { MIN_CONTRAST, SCULPTURE, SCULPTURE_SCENES, type SculptureScene } from "@/theme";
import { contrast, hexToRgb, over, type Rgb } from "../contrast";

const WHITE: Rgb = [255, 255, 255];
/** At least this much white in a derived page: full colors would fight with the figure. */
const LIGHTEN = 0.25;
/** Hues closer than this (degrees) do not separate figure and page. */
const NEAR_HUE = 45;
/** Colors weaker than this are gray and have no useful hue. */
const GRAY = 0.12;

const toHex = (c: Rgb) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const mix = (a: Rgb, b: Rgb, share: number) => over(b, share, a);

function hueOf([r, g, b]: Rgb): { hue: number; strength: number } {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (!range) return { hue: 0, strength: 0 };
  const h =
    max === r ? ((g - b) / range) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: (h * 60 + 360) % 360, strength: range / 255 };
}

function fromHue(hue: number): Rgb {
  const part = (n: number) => {
    const k = (n + hue / 60) % 6;
    return 255 * (1 - Math.max(0, Math.min(1, k, 4 - k)));
  };
  return [part(5), part(3), part(1)];
}

/** Colors of the scene for a song: picked by hand for our palettes, derived for all others. */
export function sceneOf({
  accentColor,
  secondaryColor,
}: {
  accentColor: string;
  secondaryColor: string;
}): SculptureScene {
  const known = SCULPTURE_SCENES[accentColor.toUpperCase()];
  if (known) return known;
  const accent = hexToRgb(accentColor);
  const second = hexToRgb(secondaryColor);
  const a = hueOf(accent);
  const b = hueOf(second);
  const apart = Math.abs(((a.hue - b.hue + 540) % 360) - 180);
  const clash = b.strength < GRAY || (a.strength >= GRAY && apart < NEAR_HUE);
  const base = clash ? fromHue((a.hue + 150) % 360) : second;
  const ink = hexToRgb(SCULPTURE.ink);
  let share = LIGHTEN;
  while (share < 1 && contrast(ink, mix(base, WHITE, share)) < MIN_CONTRAST.text) share += 0.05;
  return {
    page: toHex(mix(base, WHITE, Math.min(1, share))),
    accent: accentColor,
    second: secondaryColor,
    band: [
      "#FFFFFF",
      toHex(mix(accent, WHITE, 0.4)),
      toHex(mix(accent, second, 0.4)),
      toHex(mix(second, WHITE, 0.3)),
    ],
  };
}
