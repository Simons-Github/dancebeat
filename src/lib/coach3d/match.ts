import { angleDiff } from "../angle";
import type { Angles } from "../types";
import { GLOW_JOINTS, type GlowJoint } from "./joints";
import type { CoachSide } from "./motion";

/** A joint this close to the coach counts as matched. */
export const MATCH_DEG = 25;
/** Share of the way to the new level per drawn frame (soft on and off). */
const FADE = 0.12;

const mirrored = (j: GlowJoint) =>
  (j.startsWith("left") ? j.replace("left", "right") : j.replace("right", "left")) as GlowJoint;

/**
 * Which joints of the coach light up because the player holds them like the coach. Only matches
 * are shown: a live "wrong" per joint is not reliable enough (docs/scoring.md, Gelenk-Feedback).
 */
export class MatchGlow {
  private target: Partial<Record<GlowJoint, number>> = {};
  private readonly level: Partial<Record<GlowJoint, number>> = {};

  /** `side`: in the front view the coach is a mirror image, so the player's left is its right. */
  constructor(private readonly side: CoachSide = "front") {}

  update(player: Angles | null, coach: Angles | null | undefined) {
    this.target = {};
    if (!player || !coach) return;
    for (const j of GLOW_JOINTS) {
      const a = player[j];
      const b = coach[j];
      if (a == null || b == null || Math.abs(angleDiff(a, b)) > MATCH_DEG) continue;
      this.target[this.side === "front" ? mirrored(j) : j] = 1;
    }
  }

  /** Levels for the next drawn frame. */
  next(): Partial<Record<GlowJoint, number>> {
    for (const j of GLOW_JOINTS) {
      const now = this.level[j] ?? 0;
      this.level[j] = now + ((this.target[j] ?? 0) - now) * FADE;
    }
    return this.level;
  }
}
