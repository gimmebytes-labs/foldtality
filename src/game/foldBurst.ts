import * as THREE from 'three';
import type { CreaseQuality } from '../models/paper';

/**
 * Fold Burst: one hold-and-release per fold run instead of a QTE per fold.
 *
 * Hold F: a beat pulses and every beat stacks one more fold onto the pending burst.
 * Release F: all pending folds are creased in one go. The release timing inside the
 * current beat grades the whole burst: let go in the gold tail of a beat (just before the
 * next fold snaps in) for Perfect, a bit earlier for Good, right after a beat for Sloppy.
 *
 * Pure rules: no sound, FX or scene access. Times are in ms (performance.now()).
 */
export interface BurstRelease {
  count: number;
  quality: CreaseQuality;
}

export class FoldBurst {
  public isHolding = false;
  public startTime = 0;
  /** Beat length in ms. Shrinks with every fold already on the sheet. */
  public beatMs = 600;
  /** Gold zone inside a beat (phase 0..1): [perfectStart, 1). */
  public perfectStart = 0.68;
  /** Good zone: [goodStart, perfectStart). */
  public goodStart = 0.44;
  /** Folds the sheet can still take. */
  public maxCount = 1;

  /** Start holding. `folds` is what is already on the sheet; `chain` tightens the gold zone. */
  public begin(folds: number, maxFolds: number, chain = 0, now = performance.now()) {
    this.isHolding = true;
    this.startTime = now;
    this.maxCount = Math.max(0, maxFolds - folds);
    this.beatMs = Math.round(THREE.MathUtils.clamp(620 - folds * 26, 340, 620));
    this.perfectStart = THREE.MathUtils.clamp(0.66 + folds * 0.012 + chain * 0.008, 0.66, 0.84);
    this.goodStart = this.perfectStart - 0.24;
  }

  /** Folds that a release right now would crease (at least 1, at most maxCount). */
  public pending(now = performance.now()): number {
    if (!this.isHolding) return 0;
    const beats = Math.floor(Math.max(0, now - this.startTime) / this.beatMs);
    return Math.min(this.maxCount, 1 + beats);
  }

  /** True once the burst is capped by MAX_FOLDS: the beat stops stacking. */
  public isCapped(now = performance.now()): boolean {
    return this.isHolding && this.pending(now) >= this.maxCount;
  }

  /** Position (0..1) inside the current beat. */
  public phase(now = performance.now()): number {
    if (!this.isHolding) return 0;
    return (Math.max(0, now - this.startTime) % this.beatMs) / this.beatMs;
  }

  public gradeAt(phase: number): CreaseQuality {
    if (phase >= this.perfectStart) return 'perfect';
    if (phase >= this.goodStart) return 'good';
    return 'imperfect';
  }

  /** Stop holding and grade the burst. */
  public release(now = performance.now()): BurstRelease {
    const count = this.pending(now);
    const quality = this.gradeAt(this.phase(now));
    this.isHolding = false;
    return { count, quality };
  }

  public cancel() {
    this.isHolding = false;
  }
}
