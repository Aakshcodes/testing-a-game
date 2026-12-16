export class EnginePhysics {
  readonly idleRpm = 900;
  readonly redlineRpm = 7400;
  rpm = 900;

  /**
   * Normalized torque curve [0.45 .. 1.0] peaking around 4800 RPM.
   */
  getTorqueMultiplier(rpm: number): number {
    const n = Math.max(0, Math.min(1, (rpm - this.idleRpm) / (this.redlineRpm - this.idleRpm)));
    // Smooth bell-shaped automotive torque curve
    const peak = Math.sin(n * Math.PI * 0.88) * 0.45 + 0.55;
    // Soft rev-limiter taper near redline
    if (n > 0.94) {
      return peak * Math.max(0.15, 1 - (n - 0.94) * 14);
    }
    return peak;
  }

  updateRpm(wheelSpeedMps: number, gearRatio: number, throttle: number, dt: number): number {
    const wheelRpm = Math.abs(wheelSpeedMps) * 26.5;
    const targetFromDrivetrain = this.idleRpm + wheelRpm * Math.abs(gearRatio) * 1.15;
    const revBoost = throttle * 1100;
    const target = Math.min(this.redlineRpm, Math.max(this.idleRpm + revBoost * 0.4, targetFromDrivetrain + revBoost * 0.25));
    const rate = target > this.rpm ? 9.5 : 5.5;
    this.rpm += (target - this.rpm) * (1 - Math.exp(-rate * dt));
    return this.rpm;
  }
}
