import type { PlayerSample } from "../feedback/analyze";
import { fromLandmarks3d, type BoneId, type Skeleton3D, type Vec3 } from "../skeleton";
import type { Angles, Frame, Landmark3d } from "../types";

/**
 * The player's dance of one round, for the replay. Lives in memory only: it is replaced by the
 * next round, gone after a reload, and never stored or sent.
 */
export interface RunRecording {
  songId: string;
  /** Scored 2D angles; the only basis for the feedback. */
  samples: PlayerSample[];
  /** 3D poses for the picture of the player. */
  frames: Frame[];
}

/** Poses are averaged over this much time before and after (the live tracker jitters). */
const SMOOTH_MS = 80;
/** About ten minutes of a 30 fps camera. */
const MAX_SAMPLES = 18_000;

export class RunRecorder {
  private samples: PlayerSample[] = [];
  private poses: { timeMs: number; pose: Skeleton3D | null }[] = [];

  reset() {
    this.samples = [];
    this.poses = [];
  }

  /** Time must increase; a repeated or earlier time (pause, seek) is ignored. */
  push(timeMs: number, angles: Angles | null, world: Landmark3d[] | null | undefined) {
    const last = this.samples.at(-1);
    if (!Number.isFinite(timeMs) || (last && timeMs <= last.timeMs)) return;
    if (this.samples.length >= MAX_SAMPLES) return;
    this.samples.push({ timeMs, angles });
    this.poses.push({ timeMs, pose: world ? fromLandmarks3d(world) : null });
  }

  finish(songId: string): RunRecording | null {
    if (!this.samples.some((s) => s.angles)) return null;
    return { songId, samples: this.samples, frames: smoothPoses(this.poses) };
  }
}

/** Moving average of bone directions and turn; missing bones stay missing. */
export function smoothPoses(
  poses: readonly { timeMs: number; pose: Skeleton3D | null }[],
  halfMs = SMOOTH_MS,
): Frame[] {
  const out: Frame[] = [];
  let lo = 0;
  let hi = 0;
  for (const { timeMs, pose } of poses) {
    while (poses[lo] && poses[lo]!.timeMs < timeMs - halfMs) lo++;
    while (poses[hi] && poses[hi]!.timeMs <= timeMs + halfMs) hi++;
    if (!pose) continue;
    const near = poses.slice(lo, hi).flatMap((p) => (p.pose ? [p.pose] : []));
    const bones: Partial<Record<BoneId, Vec3>> = {};
    for (const id of Object.keys(pose.bones) as BoneId[]) {
      const sum: Vec3 = [0, 0, 0];
      for (const p of near) {
        const b = p.bones[id];
        if (b) for (const k of [0, 1, 2] as const) sum[k] += b[k];
      }
      const len = Math.hypot(...sum);
      if (len > 1e-6) bones[id] = [sum[0] / len, sum[1] / len, sum[2] / len];
    }
    let [s, c] = [0, 0];
    for (const p of near) {
      s += Math.sin((p.root.yawDeg * Math.PI) / 180);
      c += Math.cos((p.root.yawDeg * Math.PI) / 180);
    }
    const yawDeg = (Math.atan2(s, c) * 180) / Math.PI;
    out.push({
      timeMs,
      landmarks: [],
      angles: {},
      pose3d: { ...pose, root: { ...pose.root, yawDeg }, bones },
    });
  }
  return out;
}
