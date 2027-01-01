import { FONTS, SCULPTURE } from "@/theme";
import type { SculptureStage } from "./stage";

export interface PosterText {
  page: string;
  title: string;
  points: string;
}

const MARGIN = 70;

/** The sculpture as turned now, on the page color, with song and score. Drawn on the device. */
export async function posterOf(stage: SculptureStage, text: PosterText): Promise<Blob> {
  const { width, height } = SCULPTURE.poster;
  const picture = stage.picture(width, height);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const c = out.getContext("2d");
  if (!c) throw new Error("no 2D canvas");
  c.fillStyle = text.page;
  c.fillRect(0, 0, width, height);
  c.drawImage(picture, 0, 0);
  c.fillStyle = SCULPTURE.ink;
  const title = (size: number) => (c.font = `800 ${size}px ${FONTS.title}`);
  let size = 130;
  title(size);
  size *= Math.min(1, (width - 2 * MARGIN) / c.measureText(text.title).width);
  title(size);
  c.fillText(text.title, MARGIN, height - 150);
  c.font = `800 34px ${FONTS.display}`;
  c.fillText(text.points, MARGIN, height - 84);
  c.textAlign = "right";
  c.fillText("DanceBeat", width - MARGIN, height - 84);
  return new Promise((done, fail) =>
    out.toBlob((b) => (b ? done(b) : fail(new Error("no picture"))), "image/png"),
  );
}

/** `Gold in My Pocket` → `dancebeat-gold-in-my-pocket.png`. */
export function posterName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `dancebeat-${slug || "poster"}.png`;
}

/**
 * On phones the share sheet, which is the way to the photos there; elsewhere a download. Nothing
 * is uploaded by the app itself.
 */
export async function savePoster(blob: Blob, title: string) {
  const file = new File([blob], posterName(title), { type: "image/png" });
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // closed by the player
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
