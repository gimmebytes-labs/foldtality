/**
 * Simulation time: hit-stop and slow-mo. Camera, UI and focus keep running on real time;
 * everything that is "game world" advances by the delta returned from `step()`.
 */
export class GameClock {
  private hitStop = 0;
  private timeScale = 1;
  private slowMoTimer = 0;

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
}
