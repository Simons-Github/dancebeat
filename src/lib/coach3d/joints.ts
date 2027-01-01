/** Joints that can light up; named like the joints of the figure and the scored angles. */
export const GLOW_JOINTS = [
  "leftShoulder",
  "rightShoulder",
  "leftElbow",
  "rightElbow",
  "leftHip",
  "rightHip",
  "leftKnee",
  "rightKnee",
] as const;
export type GlowJoint = (typeof GLOW_JOINTS)[number];
