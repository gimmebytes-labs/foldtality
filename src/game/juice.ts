import type { BirdType } from '../models/birds';

/**
 * Camera-kick / hit-stop weight per target size (0..1): the bigger the thing you fold out
 * of the sky, the harder the camera kicks. Drone < goose < airliner / boss.
 */
const BIRD_WEIGHT: Record<BirdType, number> = {
  pigeon: 0.22,
  drone: 0.3,
  seagull: 0.38,
  goose: 0.45,
  airplane: 0.85,
  satellite: 0.9,
  iphone_duo: 1
};

/** Ambient swarm birds: a light tick, so chains stay snappy instead of stuttering. */
export const SWARM_WEIGHT = 0.08;

export function birdWeight(type: BirdType): number {
  return BIRD_WEIGHT[type];
}

/** Biome specials scale with their contact radius (cat ≈ 1 m … blimp ≈ 5 m). */
export function specialWeight(radius: number): number {
  return Math.min(0.8, Math.max(0.25, 0.15 + radius * 0.12));
}

/** Folds add a little extra punch on top of the target size. */
export function foldPunch(folds: number): number {
  return Math.min(0.15, folds * 0.012);
}
