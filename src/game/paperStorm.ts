/** Paper Storm (frenzy) tuning. */
export const STORM = {
  /** Seconds of rapid fire once the storm breaks. */
  duration: 4,
  /** Score multiplier while the storm is active. */
  scoreMult: 2,
  /** Seconds between two auto-darts. */
  fireInterval: 0.22,
  /** Frenzy charge per hit source (1 = full). */
  charge: {
    swarm: 0.07,
    /** Swarm birds knocked down by a falling neighbour. */
    swarmChain: 0.05,
    target: 0.2,
    heavy: 0.35,
    special: 0.25,
    boss: 0.2
  }
} as const;

export type StormChargeSource = keyof typeof STORM.charge;
export type StormState = 'charging' | 'ready' | 'active';

/**
 * Paper Storm: hits charge the frenzy. Full = "ready"; the game then breaks the storm at
 * the next aim view: 4 s of auto-darts without folding at ×2 points.
 */
export class PaperStorm {
  public charge = 0;
  public state: StormState = 'charging';
  /** Seconds left of an active storm. */
  public timeLeft = 0;
  private fireTimer = 0;

  public get isActive() { return this.state === 'active'; }
  public get isReady() { return this.state === 'ready'; }
  public get scoreMult() { return this.isActive ? STORM.scoreMult : 1; }

  /** Add charge for a hit. Returns true when this hit filled the meter. */
  public add(source: StormChargeSource, scale = 1): boolean {
    if (this.state !== 'charging') return false;
    this.charge = Math.min(1, this.charge + STORM.charge[source] * scale);
    if (this.charge < 1) return false;
    this.state = 'ready';
    return true;
  }

  /** Break the storm (only from "ready"). */
  public start(): boolean {
    if (this.state !== 'ready') return false;
    this.state = 'active';
    this.timeLeft = STORM.duration;
    this.fireTimer = 0;
    return true;
  }

  /**
   * Advance by real time. Returns how many darts to fire this frame and whether the
   * storm just ended.
   */
  public update(realDelta: number): { fire: number; ended: boolean } {
    if (this.state !== 'active') return { fire: 0, ended: false };
    this.timeLeft -= realDelta;
    this.charge = Math.max(0, this.timeLeft / STORM.duration);
    let fire = 0;
    this.fireTimer -= realDelta;
    while (this.fireTimer <= 0 && fire < 3) {
      fire++;
      this.fireTimer += STORM.fireInterval;
    }
    if (this.timeLeft <= 0) {
      this.reset();
      return { fire, ended: true };
    }
    return { fire, ended: false };
  }

  public reset() {
    this.state = 'charging';
    this.charge = 0;
    this.timeLeft = 0;
    this.fireTimer = 0;
  }
}
