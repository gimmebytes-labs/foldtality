import * as THREE from 'three';

/** A non-bird target living in a biome (cat, billboard, blimp, ...). */
export interface SpecialTarget {
  id: string;
  kind: string;
  name: string;
  radius: number;
  getPosition: () => THREE.Vector3;
  /** Reacts to a hit and returns the awarded points (0 = not hittable right now). */
  hit: () => number;
  /** Curiosity reward: hitting it in a campaign level refunds one sheet. */
  bonusSheet: boolean;
  banner: { title: string; sub: string };
}

export interface Biome {
  group: THREE.Group;
  specialTargets: SpecialTarget[];
  update(delta: number): void;
}
