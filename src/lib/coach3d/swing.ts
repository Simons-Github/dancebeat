import { Quaternion, Vector3 } from "three";

/** A point on a spring: it trails after its anchor, so hair keeps moving for a moment. */
export class Swing {
  private readonly tip = new Vector3();
  private readonly speed = new Vector3();
  private readonly turn = new Quaternion();
  private started = false;

  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
    private readonly maxRad: number,
  ) {}

  /**
   * `pivot`: where the part hangs, `target`: where its tip would be without inertia. Returns the
   * turn about the pivot, at most `maxRad`. A jump in time starts again from rest.
   */
  step(pivot: Vector3, target: Vector3, dtS: number): Quaternion {
    if (!this.started || dtS > 0.25 || this.tip.distanceToSquared(target) > 0.25) {
      this.tip.copy(target);
      this.speed.set(0, 0, 0);
      this.started = true;
    }
    // Small steps keep the spring stable at low frame rates.
    const steps = Math.max(1, Math.ceil(dtS / (1 / 120)));
    const h = dtS / steps;
    for (let i = 0; i < steps && h > 0; i++) {
      const pull = target.clone().sub(this.tip).multiplyScalar(this.stiffness);
      this.speed.addScaledVector(pull, h).multiplyScalar(Math.max(0, 1 - this.damping * h));
      this.tip.addScaledVector(this.speed, h);
    }
    const from = target.clone().sub(pivot).normalize();
    const to = this.tip.clone().sub(pivot).normalize();
    this.turn.setFromUnitVectors(from, to);
    const angle = from.angleTo(to);
    if (angle > this.maxRad) this.turn.slerp(new Quaternion(), 1 - this.maxRad / angle);
    return this.turn;
  }
}
