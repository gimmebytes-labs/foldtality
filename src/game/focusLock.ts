import * as THREE from 'three';

/** Focus ring: scale oscillates between FOCUS_MAX_SCALE and 1.0 (perfect) with this period. */
export const FOCUS_PERIOD = 1.1;
export const FOCUS_MAX_SCALE = 2.6;
export const FOCUS_PERFECT_SCALE = 1.16;
const TICK_INTERVAL = 0.09;

export interface FocusRelease {
  accuracy: number;
  perfect: boolean;
}

/** Focus Lock: hold to pulse the ring, release on the inner circle for a Perfect Focus. */
export class FocusLock {
  public isCharging = false;
  public focusTime = 0;
  public focusScale = FOCUS_MAX_SCALE;
  private lastFocusTick = 0;

  /** Accuracy 0..1 for a given ring scale. */
  public static accuracyForScale(scale: number): number {
    return THREE.MathUtils.clamp(1 - (scale - 1) / (FOCUS_MAX_SCALE - 1), 0, 1);
  }

  public static scaleAt(t: number): number {
    return 1 + (FOCUS_MAX_SCALE - 1) * Math.abs(Math.cos((Math.PI * t) / FOCUS_PERIOD));
  }

  public get accuracy(): number {
    return FocusLock.accuracyForScale(this.focusScale);
  }

  public get isPerfect(): boolean {
    return this.focusScale <= FOCUS_PERFECT_SCALE;
  }

  public start() {
    this.isCharging = true;
    this.focusTime = 0;
    this.focusScale = FOCUS_MAX_SCALE;
    this.lastFocusTick = 0;
  }

  /** Advance the ring on real time. Returns true when a tick sound is due. */
  public update(realDelta: number): boolean {
    if (!this.isCharging) return false;
    this.focusTime += realDelta;
    this.focusScale = FocusLock.scaleAt(this.focusTime);
    const tickStep = Math.floor(this.focusTime / TICK_INTERVAL);
    if (tickStep !== this.lastFocusTick) {
      this.lastFocusTick = tickStep;
      return true;
    }
    return false;
  }

  public release(): FocusRelease {
    this.isCharging = false;
    const perfect = this.isPerfect;
    return { accuracy: perfect ? 1 : this.accuracy, perfect };
  }

  public cancel() {
    this.isCharging = false;
    this.focusScale = FOCUS_MAX_SCALE;
  }
}
