/** Hits closer together than this (seconds, real time) keep the chain alive (Curb to Cosmos uses 1.42 s). */
export const HIT_CHAIN_WINDOW = 1.4;
/** Multiplier step per chained hit and its cap. */
export const HIT_CHAIN_STEP = 0.5;
export const HIT_CHAIN_MAX_MULT = 6;

/**
 * Hit chain: every hit inside the window after the previous one raises the score
 * multiplier. It lives in the world (popups at the hit point), not in the fold meter.
 */
export class HitChain {
  /** Hits in the current chain (0 = no chain running). */
  public count = 0;
  public best = 0;
  /** Seconds left before the chain drops. */
  public timeLeft = 0;

  /** Register a hit. Returns the multiplier this hit scores with. */
  public hit(): number {
    this.count = this.timeLeft > 0 ? this.count + 1 : 1;
    this.timeLeft = HIT_CHAIN_WINDOW;
    this.best = Math.max(this.best, this.count);
    return this.multiplier;
  }

  /** Score multiplier of the current chain (×1 for a single hit). */
  public get multiplier(): number {
    return Math.min(HIT_CHAIN_MAX_MULT, 1 + Math.max(0, this.count - 1) * HIT_CHAIN_STEP);
  }

  /** Share of the window left (0..1), for HUD/FX pulses. */
  public get heat(): number {
    return this.count > 1 ? this.timeLeft / HIT_CHAIN_WINDOW : 0;
  }

  /** Advance by real time. Returns true when the chain just expired. */
  public update(realDelta: number): boolean {
    if (this.timeLeft <= 0) return false;
    this.timeLeft -= realDelta;
    if (this.timeLeft > 0) return false;
    this.timeLeft = 0;
    const had = this.count > 1;
    this.count = 0;
    return had;
  }

  public reset() {
    this.count = 0;
    this.timeLeft = 0;
    this.best = 0;
  }
}
