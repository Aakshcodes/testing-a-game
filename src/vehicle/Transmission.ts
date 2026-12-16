export class Transmission {
  readonly gearRatios = [3.4, 2.25, 1.58, 1.18, 0.92, 0.76];
  readonly reverseRatio = -3.1;
  currentGear = 1; // -1 = R, 0 = N, 1..6 = forward
  private shiftCooldown = 0;

  get displayGear(): string {
    if (this.currentGear === -1) return 'R';
    if (this.currentGear === 0) return 'N';
    return String(this.currentGear);
  }

  get activeRatio(): number {
    if (this.currentGear === -1) return this.reverseRatio;
    if (this.currentGear === 0) return 0;
    return this.gearRatios[this.currentGear - 1];
  }

  update(forwardSpeedMps: number, rpm: number, throttle: number, brake: number, dt: number): void {
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // Reverse engagement when nearly stopped and braking
    if (forwardSpeedMps < 0.8 && brake > 0.2 && throttle < 0.1) {
      this.currentGear = -1;
      return;
    }
    if (this.currentGear === -1 && throttle > 0.15 && forwardSpeedMps > -1.0) {
      this.currentGear = 1;
      return;
    }
    if (this.currentGear <= 0) {
      if (throttle > 0.1 && forwardSpeedMps >= -0.5) {
        this.currentGear = 1;
      }
      return;
    }

    if (this.shiftCooldown > 0) return;

    const upshiftRpm = throttle > 0.7 ? 6750 : 5400;
    const downshiftRpm = 2350;

    if (rpm > upshiftRpm && this.currentGear < this.gearRatios.length) {
      this.currentGear++;
      this.shiftCooldown = 0.35;
    } else if (rpm < downshiftRpm && this.currentGear > 1) {
      this.currentGear--;
      this.shiftCooldown = 0.3;
    }
  }

  reset(): void {
    this.currentGear = 1;
    this.shiftCooldown = 0;
  }
}
