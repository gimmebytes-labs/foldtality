import type { CreaseQuality } from '../models/paper';

/** Stress added by one fold, before the quality multiplier. */
export function foldStress(foldsAfter: number): number {
  return foldsAfter <= 3 ? 4 : (foldsAfter - 3) * 7;
}
export const STRESS_QUALITY_MULT: Record<CreaseQuality, number> = { perfect: 0.35, good: 1.0, imperfect: 1.8 };
export const MAX_FOLDS = 12;
export const TEAR_STRESS = 100;
/** Perfect fold-burst releases in a row that ignite the Paper Rocket (GIMME-95). */
export const ROCKET_RELEASES = 3;

export interface FoldOutcome {
  quality: CreaseQuality;
  chain: number;
  /** True when this fold pushed the stress over the tear limit. */
  tear: boolean;
}

/**
 * Crease Chain and tear stress. Timing lives in FoldBurst; this module only scores folds.
 * Pure rules: no sound, FX or scene access. The game facade reacts to the returned values.
 */
export class CreaseChain {
  public chain = 0;
  public bestChain = 0;
  public stress = 0;
  /** Perfect fold-burst releases in a row on this sheet. */
  public perfectReleases = 0;
  /** The Paper Rocket already ignited on this sheet (balance cap: once per sheet). */
  public rocketUsed = false;
  private stressCreakTimer = 0;

  /** Stress the next fold would add for a given quality. */
  public preview(folds: number, quality: CreaseQuality = 'good'): number {
    return foldStress(folds + 1) * STRESS_QUALITY_MULT[quality];
  }

  /** Total stress a burst of `count` folds of one quality would add. */
  public previewBurst(folds: number, count: number, quality: CreaseQuality = 'good'): number {
    let total = 0;
    for (let i = 0; i < count; i++) total += this.preview(folds + i, quality);
    return total;
  }

  /** Apply a fold: perfects stack the chain, goods hold it, sloppy folds break it. */
  public apply(quality: CreaseQuality, foldsBefore: number): FoldOutcome {
    if (quality === 'perfect') this.chain++;
    else if (quality === 'imperfect') this.chain = 0;
    this.bestChain = Math.max(this.bestChain, this.chain);
    this.stress += this.preview(foldsBefore, quality);
    return { quality, chain: this.chain, tear: this.stress >= TEAR_STRESS };
  }

  /**
   * Grade one fold-burst release for the rocket streak: Perfect counts up, anything else
   * starts over. Returns true exactly once per sheet, when the streak reaches ROCKET_RELEASES.
   */
  public registerRelease(quality: CreaseQuality): boolean {
    this.perfectReleases = quality === 'perfect' ? this.perfectReleases + 1 : 0;
    if (this.rocketUsed || this.perfectReleases < ROCKET_RELEASES) return false;
    this.rocketUsed = true;
    return true;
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
    this.chain = 0;
    this.stress = 0;
    this.perfectReleases = 0;
    this.rocketUsed = false;
  }

  public resetLevel() {
    this.resetSheet();
    this.bestChain = 0;
  }
}
