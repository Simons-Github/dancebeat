import { FONTS } from "@/theme";
import { prepareBody } from "../coach3d/sharedBody";
import { SculptureStage } from "./stage";

/**
 * One stage for all screens. Each screen takes its canvas into its own element, so the band of
 * the dance can turn into the sculpture of the result without building the scene again. When no
 * screen holds it for a while it is thrown away: the pose detection needs a WebGL context too.
 */
const KEEP_MS = 4000;

let stage: SculptureStage | null = null;
let holder: symbol | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export interface Claim {
  stage: SculptureStage;
  /** Gives the canvas back. Safe to call twice. */
  release(): void;
}

function drop() {
  stage?.canvas.remove();
  stage?.dispose();
  stage = null;
}

/** Throws without WebGL. The newest claim wins; an older screen just stops drawing. */
export async function claimStage(parent: HTMLElement): Promise<Claim> {
  clearTimeout(timer);
  // The print on the disc is drawn on a canvas, which does not wait for fonts by itself.
  await Promise.all([
    prepareBody(),
    document.fonts?.load(`800 100px ${FONTS.title}`).catch(() => []),
  ]);
  clearTimeout(timer);
  if (stage?.canvas.dataset["lost"]) drop();
  if (!stage) {
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    canvas.addEventListener("webglcontextlost", () => (canvas.dataset["lost"] = "1"));
    stage = new SculptureStage(canvas);
  }
  const mine = Symbol("claim");
  holder = mine;
  const own = stage;
  parent.appendChild(own.canvas);
  return {
    stage: own,
    release() {
      if (holder !== mine) return;
      holder = null;
      own.canvas.remove();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!holder) drop();
      }, KEEP_MS);
    },
  };
}
