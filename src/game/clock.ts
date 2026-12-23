/**
 * Simulation time: hit-stop and slow-mo. Camera, UI and focus keep running on real time;
 * everything that is "game world" advances by the delta returned from `step()`.
 */
export class GameClock {
  private hitStop = 0;
  private timeScale = 1;
  private slowMoTimer = 0;
  private timers = new Set<number>();

  /** Freeze the simulation for a few frames (hit-stop). Never shortens an active freeze. */
  public freeze(seconds: number) {
    this.hitStop = Math.max(this.hitStop, seconds);
  }

  public slowMo(scale: number, seconds: number) {
    this.timeScale = scale;
    this.slowMoTimer = seconds;
  }

  public reset() {
    this.timeScale = 1;
    this.slowMoTimer = 0;
  }

  /** Advance timers by real time and return the simulation delta for this frame. */
  public step(realDelta: number): number {
    let delta = realDelta * this.timeScale;
    if (this.hitStop > 0) {
      this.hitStop -= realDelta;
      delta = 0;
    }
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= realDelta;
      if (this.slowMoTimer <= 0) this.timeScale = 1;
    }
    return delta;
  }

  /**
   * Level-scoped timeout (real time). Every delayed game action goes through here so a
   * level restart can drop all of them: a finale or fail timer must never fire into a new run.
   */
  public schedule(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  public cancel(id: number | null) {
    if (id === null) return;
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  /** Drop every pending level timer (level start / retry / level select). */
  public cancelAll() {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
  }

  /** Number of pending level timers (for tests and debugging). */
  public get pending(): number {
    return this.timers.size;
  }
}
