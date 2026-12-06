// Contract between the tracker bench runner (run.ts) and its browser page (harness/main.ts).
import type { PoseModel } from "../../src/lib/mediapipe.ts";
import type { PoseDelegate } from "../../src/lib/poseEstimator.ts";
import type { MultiPoseTrack } from "../../src/lib/targetPerson.ts";

export interface Job {
  /** Output name, unique per run. */
  name: string;
  /** Absolute path of the video file; the page only ever sees its index. */
  video: string;
  model: PoseModel;
  delegate: PoseDelegate;
  /** Sample grid in video time. */
  intervalMs: number;
  /** People the model looks for: 1 as in live play, more as in the video import. */
  numPoses: number;
}

export interface JobResult {
  name: string;
  delegate: PoseDelegate;
  renderer: string;
  /** Duration of every detection call in ms, in sample order. */
  detectMs: number[];
  track: MultiPoseTrack;
}
