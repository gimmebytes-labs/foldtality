import * as THREE from 'three';
import type { CreaseQuality } from '../models/paper';

/** Stress added by one fold, before the quality multiplier. */
export function foldStress(foldsAfter: number): number {
  return foldsAfter <= 3 ? 4 : (foldsAfter - 3) * 7;
}
export const STRESS_QUALITY_MULT: Record<CreaseQuality, number> = { perfect: 0.35, good: 1.0, imperfect: 1.8 };
export const MAX_FOLDS = 12;
export const TEAR_STRESS = 100;

export interface CreaseWindow {
  duration: number;
  start: number;
  end: number;
}

export interface FoldOutcome {
  quality: CreaseQuality;
  chain: number;
  /** True when this fold pushed the stress over the tear limit. */
  tear: boolean;
}

/**
 * Crease Chain timing minigame and tear stress. Pure rules: no sound, FX or scene access.
 * The game facade reacts to the returned values.
 */
export class CreaseChain {
  public isCreasing = false;
  public creaseStartTime = 0;
  public creaseDuration = 650;
  public sweetspotStart = 0.5;
  public sweetspotEnd = 0.75;
  public creaseProgress = 0;
  public chain = 0;
  public bestChain = 0;
  public stress = 0;
  private stressCreakTimer = 0;

  /** Stress the next fold would add for a given quality. */
  public preview(folds: number, quality: CreaseQuality = 'good'): number {
    return foldStress(folds + 1) * STRESS_QUALITY_MULT[quality];
  }

  /** Open a crease window. Every chain step and every fold narrows it and speeds the needle. */
  public start(folds: number, now = performance.now()): CreaseWindow {
    this.isCreasing = true;
    this.creaseStartTime = now;
    this.creaseProgress = 0;
    const width = THREE.MathUtils.clamp(0.26 - folds * 0.012 - this.chain * 0.018, 0.09, 0.26);
    const minStart = 0.28;
    const maxStart = 0.92 - width;
    this.sweetspotStart = minStart + Math.random() * (maxStart - minStart);
    this.sweetspotEnd = this.sweetspotStart + width;
    this.creaseDuration = Math.round(THREE.MathUtils.clamp(820 - folds * 26 - this.chain * 45, 430, 900));
    return { duration: this.creaseDuration, start: this.sweetspotStart, end: this.sweetspotEnd };
  }

  /** Close the window and grade where the needle stopped. */
  public commit(now = performance.now()): CreaseQuality {
    this.isCreasing = false;
    const p = Math.min(1, (now - this.creaseStartTime) / this.creaseDuration);
    if (p >= this.sweetspotStart && p <= this.sweetspotEnd) return 'perfect';
    if (p >= this.sweetspotStart - 0.1 && p <= this.sweetspotEnd + 0.1) return 'good';
    return 'imperfect';
  }

  /** Apply a fold: perfects stack the chain, goods hold it, sloppy folds break it. */
  public apply(quality: CreaseQuality, foldsBefore: number): FoldOutcome {
    this.isCreasing = false;
    if (quality === 'perfect') this.chain++;
    else if (quality === 'imperfect') this.chain = 0;
    this.bestChain = Math.max(this.bestChain, this.chain);
    this.stress += this.preview(foldsBefore, quality);
    return { quality, chain: this.chain, tear: this.stress >= TEAR_STRESS };
  }

  /** Advance the needle. Returns true when it ran out (which counts as a sloppy fold). */
  public update(now = performance.now()): boolean {
    if (!this.isCreasing) return false;
    this.creaseProgress = Math.min(1, (now - this.creaseStartTime) / this.creaseDuration);
    if (this.creaseProgress >= 1) {
      this.isCreasing = false;
      return true;
    }
    return false;
  }

  /**
   * Near-tear tremble level (0..1) and whether a creak sound is due this frame.
   * Returns null while the stress is below the warning threshold.
   */
  public tremble(realDelta: number): { level: number; creak: boolean } | null {
    if (this.stress <= 60) return null;
    const level = (this.stress - 60) / 40;
    this.stressCreakTimer -= realDelta;
    let creak = false;
    if (this.stressCreakTimer <= 0) {
      this.stressCreakTimer = 1.6 - level;
      creak = true;
    }
    return { level, creak };
  }

  /** New sheet: chain and stress start over (best chain is kept for the level). */
  public resetSheet() {
    this.isCreasing = false;
    this.chain = 0;
    this.stress = 0;
  }

  public resetLevel() {
    this.resetSheet();
    this.bestChain = 0;
  }
}
